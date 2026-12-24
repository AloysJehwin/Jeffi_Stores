"""Speech engines per call: Sarvam (default) or Azure AI Speech for STT and for TTS, chosen separately.

A workflow call can pick its own (Speech-to-text and Text-to-speech nodes): the session's `speech` overrides provider,
model, mode, voice and speed over Settings › Providers for that call only. The chosen engine is tried first; when it can't start (no credentials, the service refuses to build) the other one is
used and the call goes on. A failure after the call has started is not handled here: that is the ProviderWatch's
apology path. Pipecat is imported inside the builders, so nothing loads until a call runs. What the start of a call needs
from the services (connecting in the background, playing ready audio) is in speech_services.py.
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import TYPE_CHECKING, Any

from .config import SPEECH_ENGINES
from .log import get_logger

if TYPE_CHECKING:
    from .provider_config import VoiceConfig

log = get_logger("voice.speech")

# Azure neural voices, one per supported language (all en-IN and Indic locales Azure ships a standard voice for).
DEFAULT_AZURE_VOICES: dict[str, str] = {
    "en": "en-IN-NeerjaNeural",
    "hi": "hi-IN-SwaraNeural",
    "ta": "ta-IN-PallaviNeural",
    "te": "te-IN-ShrutiNeural",
    "kn": "kn-IN-SapnaNeural",
    "ml": "ml-IN-SobhanaNeural",
    "mr": "mr-IN-AarohiNeural",
    "bn": "bn-IN-TanishaaNeural",
    "gu": "gu-IN-DhwaniNeural",
}

# Sarvam bulbul:v3 speakers when nobody names one the model has: female, like the personas (the model's own default,
# shubh, is male). Every speaker reads every language.
DEFAULT_SARVAM_VOICES: dict[str, str] = {"en": "priya", "hi": "priya", "ta": "kavya", "te": "shreya", "kn": "roopa",
                                         "ml": "simran", "mr": "ritu", "bn": "ishita", "gu": "neha"}

# The Sarvam models Pipecat's services take, the default first. Any other name (a typing mistake on the canvas, or
# bulbul:v2, which Sarvam has retired) would leave the call without speech.
STT_MODELS = ("saaras:v3", "saaras:v4")
TTS_MODELS = ("bulbul:v3", "bulbul:v3-beta", "bulbul:v4-flash")
SILENT_LINES = 2  # in a row, without any audio: the voice is gone, and the call ends (`tts_error`)

_AZURE_VOICE = re.compile(r"^[a-z]{2,3}-[A-Z]{2,4}-[A-Za-z0-9:_-]+Neural$")


def is_azure_voice(name: str) -> bool:
    return bool(_AZURE_VOICE.match(name or ""))


def speech_opts(speech: Any, kind: str) -> dict[str, Any]:
    """The overrides a workflow call set for `kind` ("stt" or "tts"), or {}."""
    part = speech.get(kind) if isinstance(speech, dict) else None
    return {k: v for k, v in part.items() if v not in (None, "")} if isinstance(part, dict) else {}


def _provider(opts: dict[str, Any] | None, configured: str) -> str:
    p = (opts or {}).get("provider")
    return p if p in SPEECH_ENGINES else configured


def chosen_engine(opts: dict[str, Any] | None, configured: str) -> str:
    """The engine asked for: the node's provider when it names one, else Settings › Providers (logged beside the one that ran)."""
    return _provider(opts, configured)


def engine_order(chosen: str, cfg: VoiceConfig) -> list[str]:
    """Engines to try, best first: the chosen one when it has credentials, then the other one. With neither usable,
    just the chosen one (building it then fails loudly; `cfg.missing()` normally refuses the call earlier)."""
    ready = {"sarvam": cfg.sarvam_ready(), "azure": cfg.azure_ready()}
    other = "azure" if chosen == "sarvam" else "sarvam"
    order = [e for e in (chosen, other) if ready[e]]
    return order or [chosen]


def _build_stt(engine: str, cfg: VoiceConfig, settings: Any, language: Any, opts: dict[str, Any] | None = None) -> Any:
    o = opts or {}
    if engine == "azure":
        from pipecat.services.azure.stt import AzureSTTService

        return AzureSTTService(
            api_key=cfg.azure_api_key,
            region=cfg.azure_region,
            settings=AzureSTTService.Settings(language=language),
        )
    from pipecat.services.sarvam.stt import SarvamSTTService

    from .speech_services import stt_class

    return stt_class(SarvamSTTService)(
        api_key=cfg.sarvam_api_key,
        mode=o.get("mode") or settings.stt_mode,
        settings=SarvamSTTService.Settings(model=stt_model(cfg, settings, o), language=language),
    )


def _model(known: tuple[str, ...], *wanted: Any) -> str:
    """The first model wanted that there is."""
    for name in wanted:
        if name in known:
            return name
        if name:
            log.warning("unknown speech model", model=str(name)[:60])
    return known[0]


def stt_model(cfg: VoiceConfig, settings: Any, opts: dict[str, Any] | None = None) -> str:
    return _model(STT_MODELS, (opts or {}).get("model"), cfg.stt_model, settings.stt_model)


def tts_model(cfg: VoiceConfig, settings: Any, opts: dict[str, Any] | None = None) -> str:
    return _model(TTS_MODELS, (opts or {}).get("model"), cfg.tts_model, settings.tts_model)


def azure_voice(cfg: VoiceConfig, language_code: str, persona_voice: str = "") -> str:
    return persona_voice if is_azure_voice(persona_voice) else cfg.azure_voice_for(language_code)


@lru_cache(maxsize=64)  # said once: every call of a campaign asks for the same one
def _warn_of_voice(model: str, name: str) -> None:
    log.warning("voice of another Sarvam model", model=model, voice=name)


def sarvam_voice(model: str, language_code: str, *wanted: str) -> str:
    """The first voice wanted that `model` may have, else the language's default ("" for a model with speakers of its own).
    Bulbul v3 gives no speech for a v2 voice, which older settings still name. Only a name Pipecat lists for another model is
    refused: its lists are shorter than Sarvam's."""
    from pipecat.services.sarvam.tts import TTS_MODEL_CONFIGS

    own = TTS_MODEL_CONFIGS[model].speakers
    others = {name for m in TTS_MODEL_CONFIGS.values() for name in m.speakers} - set(own)
    for name in wanted:
        if not name or is_azure_voice(name):
            continue
        if name.lower() not in others:
            return name
        _warn_of_voice(model, name[:60])
    default = DEFAULT_SARVAM_VOICES.get((language_code or "").split("-")[0].lower(), DEFAULT_SARVAM_VOICES["en"])
    return default if default in own else ""


def _build_tts(
    engine: str, cfg: VoiceConfig, settings: Any, language: Any, language_code: str, persona_voice: str, opts: dict[str, Any] | None = None
) -> Any:
    from .speech_services import tts_class

    o = opts or {}
    persona_voice = o.get("voice") or persona_voice
    if engine == "azure":
        from pipecat.services.azure.tts import AzureTTSService

        return tts_class(AzureTTSService)(
            api_key=cfg.azure_api_key,
            region=cfg.azure_region,
            settings=AzureTTSService.Settings(voice=azure_voice(cfg, language_code, persona_voice), language=language),
            max_consecutive_zero_audio_contexts=SILENT_LINES,
        )
    from pipecat.services.sarvam.tts import SarvamTTSService

    model = tts_model(cfg, settings, o)
    try:
        pace = min(2.0, max(0.5, float(o["speed"]))) if "speed" in o else settings.tts_pace
    except (TypeError, ValueError):
        pace = settings.tts_pace
    tts_settings = SarvamTTSService.Settings(model=model, language=language, pace=pace)
    if model.startswith("bulbul:v3"):
        tts_settings.temperature = settings.tts_temperature
    voice = sarvam_voice(model, language_code, persona_voice, cfg.voice_for(language_code))
    if voice:
        tts_settings.voice = voice
    return tts_class(SarvamTTSService, background=True)(
        api_key=cfg.sarvam_api_key, settings=tts_settings, max_consecutive_zero_audio_contexts=SILENT_LINES
    )


def _first(kind: str, order: list[str], build: Any) -> tuple[Any, str]:
    failed: Exception | None = None
    for i, engine in enumerate(order):
        try:
            return build(engine), engine
        except Exception as e:  # noqa: BLE001 - any failure to start moves on to the other engine
            failed = e
            log.warning(
                "speech engine failed to start",
                kind=kind,
                engine=engine,
                error=type(e).__name__,
                fallback=order[i + 1] if i + 1 < len(order) else None,
            )
    assert failed is not None
    raise failed


def build_stt(cfg: VoiceConfig, settings: Any, language: Any, opts: dict[str, Any] | None = None) -> tuple[Any, str]:
    """(service, engine used). `opts`: a workflow call's Speech-to-text overrides (speech_opts)."""
    return _first(
        "stt", engine_order(_provider(opts, cfg.stt_provider), cfg), lambda e: _build_stt(e, cfg, settings, language, opts)
    )


def build_tts(
    cfg: VoiceConfig, settings: Any, language: Any, language_code: str, persona_voice: str = "", opts: dict[str, Any] | None = None
) -> tuple[Any, str]:
    """(service, engine used). `opts`: a workflow call's Text-to-speech overrides (speech_opts)."""
    return _first(
        "tts",
        engine_order(_provider(opts, cfg.tts_provider), cfg),
        lambda e: _build_tts(e, cfg, settings, language, language_code, persona_voice, opts),
    )
