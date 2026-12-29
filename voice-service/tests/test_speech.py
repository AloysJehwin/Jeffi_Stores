"""Engine choice per call: Sarvam by default, Azure when chosen, the other one when the chosen can't start.
Nothing connects: the pipecat services are built, never started."""

from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any

import pytest

from voice_service import speech
from voice_service.config import Settings, load_settings
from voice_service.provider_config import merge

AZURE = {"azureSpeech": {"region": "centralindia"}}
AZ = {"azure_speech_key": "fake-azure-key"}  # credentials are env-only


def cfg_for(settings: Settings, remote: dict[str, Any] | None = None, **env: Any):
    return merge(remote or {}, replace(settings, **env))


def test_sarvam_is_the_default_engine(settings: Settings) -> None:
    cfg = cfg_for(settings, AZURE, **AZ)
    assert (cfg.stt_provider, cfg.tts_provider) == ("sarvam", "sarvam")
    assert speech.engine_order("sarvam", cfg) == ["sarvam", "azure"]


def test_engine_order_skips_an_engine_without_credentials(settings: Settings) -> None:
    sarvam_only = cfg_for(settings)
    assert speech.engine_order("azure", sarvam_only) == ["sarvam"]
    azure_only = cfg_for(settings, AZURE, sarvam_api_key="", **AZ)
    assert speech.engine_order("sarvam", azure_only) == ["azure"]
    assert speech.engine_order("azure", azure_only) == ["azure"]
    none = cfg_for(settings, sarvam_api_key="")
    assert speech.engine_order("azure", none) == ["azure"]


def test_env_picks_the_engines_and_the_region(monkeypatch: pytest.MonkeyPatch) -> None:
    s = load_settings({"VOICE_STT_PROVIDER": "Azure", "VOICE_TTS_PROVIDER": "nonsense", "AZURE_SPEECH_KEY": "k"})
    assert (s.stt_provider, s.tts_provider, s.azure_speech_region, s.azure_speech_key) == ("azure", "sarvam", "centralindia", "k")
    assert load_settings({"AZURE_SPEECH_REGION": "SouthIndia"}).azure_speech_region == "southindia"


def test_every_language_has_an_azure_neural_voice() -> None:
    from voice_service.pipeline import SUPPORTED_LANGS

    assert set(speech.DEFAULT_AZURE_VOICES) == set(SUPPORTED_LANGS)
    for lang, voice in speech.DEFAULT_AZURE_VOICES.items():
        assert speech.is_azure_voice(voice) and voice.startswith(f"{lang}-IN-")
    assert not speech.is_azure_voice("priya")


def test_azure_voice_prefers_the_controllers_then_the_default(settings: Settings) -> None:
    cfg = cfg_for(settings, {"azureSpeech": {"voices": {"hi": "hi-IN-MadhurNeural"}}})
    assert speech.azure_voice(cfg, "hi") == "hi-IN-MadhurNeural"
    assert speech.azure_voice(cfg, "ta") == "ta-IN-PallaviNeural"
    # a Sarvam speaker id from the session never reaches Azure; an Azure voice id from it does
    assert speech.azure_voice(cfg, "hi", "priya") == "hi-IN-MadhurNeural"
    assert speech.azure_voice(cfg, "hi", "hi-IN-SwaraNeural") == "hi-IN-SwaraNeural"


def lang(code: str) -> Any:
    from voice_service.pipeline import pipecat_language

    return pipecat_language(code)


def test_azure_services_are_built_with_the_region_and_voice(settings: Settings) -> None:
    from pipecat.services.azure.stt import AzureSTTService
    from pipecat.services.azure.tts import AzureTTSService

    cfg = cfg_for(settings, {**AZURE, "speech": {"sttProvider": "azure", "ttsProvider": "azure"}}, **AZ)
    stt, stt_engine = speech.build_stt(cfg, settings, lang("ta"))
    tts, tts_engine = speech.build_tts(cfg, settings, lang("ta"), "ta")
    assert (stt_engine, tts_engine) == ("azure", "azure")
    assert isinstance(stt, AzureSTTService) and isinstance(tts, AzureTTSService)
    assert tts._settings.voice == "ta-IN-PallaviNeural"
    assert str(stt._settings.language) == "ta-IN"


def test_sarvam_services_use_the_session_voice(settings: Settings) -> None:
    from pipecat.services.sarvam.stt import SarvamSTTService
    from pipecat.services.sarvam.tts import SarvamTTSService

    cfg = cfg_for(settings, {"sarvam": {"apiKey": "k", "voices": {"hi": "priya"}}})
    stt, _ = speech.build_stt(cfg, settings, lang("hi"))
    tts, engine = speech.build_tts(cfg, settings, lang("hi"), "hi", "ritu")
    assert isinstance(stt, SarvamSTTService) and isinstance(tts, SarvamTTSService) and engine == "sarvam"
    assert tts._settings.voice == "ritu"
    # an Azure voice id in the session is not a Sarvam speaker: the configured per-language voice is used instead
    tts, _ = speech.build_tts(cfg, settings, lang("hi"), "hi", "hi-IN-SwaraNeural")
    assert tts._settings.voice == "priya"


def test_a_missing_azure_key_falls_back_to_sarvam_without_building_azure(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    tried: list[str] = []
    real = speech._build_stt
    monkeypatch.setattr(speech, "_build_stt", lambda e, *a: (tried.append(e), real(e, *a))[1])
    cfg = cfg_for(settings, {"speech": {"sttProvider": "azure", "ttsProvider": "azure"}})
    _, engine = speech.build_stt(cfg, settings, lang("hi"))
    assert engine == "sarvam" and tried == ["sarvam"]


def test_a_chosen_engine_that_fails_to_start_falls_back_to_the_other(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    real_stt, real_tts = speech._build_stt, speech._build_tts

    def boom_stt(engine: str, *a: Any) -> Any:
        if engine == "azure":
            raise ValueError("Either 'region' or 'private_endpoint' must be provided.")
        return real_stt(engine, *a)

    def boom_tts(engine: str, *a: Any) -> Any:
        if engine == "sarvam":
            raise RuntimeError("sarvam refused")
        return real_tts(engine, *a)

    monkeypatch.setattr(speech, "_build_stt", boom_stt)
    monkeypatch.setattr(speech, "_build_tts", boom_tts)
    cfg = cfg_for(settings, {**AZURE, "speech": {"sttProvider": "azure", "ttsProvider": "sarvam"}}, **AZ)
    assert speech.build_stt(cfg, settings, lang("hi"))[1] == "sarvam"
    assert speech.build_tts(cfg, settings, lang("hi"), "hi")[1] == "azure"


def test_both_engines_failing_raises_the_last_error(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(engine: str, *a: Any) -> Any:
        raise RuntimeError(f"{engine} down")

    monkeypatch.setattr(speech, "_build_stt", boom)
    cfg = cfg_for(settings, AZURE, **AZ)
    with pytest.raises(RuntimeError, match="azure down"):
        speech.build_stt(cfg, settings, lang("hi"))


async def test_the_pipeline_wires_up_with_azure_engines(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer
    from pipecat.services.azure.stt import AzureSTTService
    from pipecat.services.azure.tts import AzureTTSService
    from test_pipeline import runtime

    from voice_service import pipeline as pl

    built: list[Any] = []
    real = pl.build_stt
    monkeypatch.setattr(pl, "build_stt", lambda *a: built.append(real(*a)) or built[-1])
    rt = runtime(settings, persona={"name": "Priya", "voiceId": "priya"})
    rt.cfg = cfg_for(settings, {**AZURE, "speech": {"sttProvider": "azure", "ttsProvider": "azure"}}, **AZ)
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert isinstance(built[0][0], AzureSTTService) and built[0][1] == "azure"
    assert isinstance(rt.tts, AzureTTSService) and rt.tts._settings.voice == "hi-IN-SwaraNeural"
    assert callable(rt.tts.set_ready)  # it can play a greeting made while the phone rang


def test_a_workflow_calls_speech_overrides_are_read_by_kind() -> None:
    sp = {"stt": {"provider": "azure", "model": "", "mode": None, "language": "hi"}, "tts": {"voice": "ritu", "speed": 1.2}}
    assert speech.speech_opts(sp, "stt") == {"provider": "azure", "language": "hi"}
    assert speech.speech_opts(sp, "tts") == {"voice": "ritu", "speed": 1.2}
    assert speech.speech_opts(None, "stt") == {} and speech.speech_opts({"stt": "x"}, "stt") == {}


def test_the_nodes_provider_comes_first_and_auto_keeps_the_setting(settings: Settings) -> None:
    cfg = cfg_for(settings, {**AZURE, "speech": {"sttProvider": "sarvam", "ttsProvider": "sarvam"}}, **AZ)
    assert speech.chosen_engine({"provider": "azure"}, cfg.stt_provider) == "azure"
    assert speech.chosen_engine({"provider": "auto"}, cfg.stt_provider) == "sarvam"
    assert speech.chosen_engine({}, cfg.tts_provider) == "sarvam"
    assert speech.engine_order(speech.chosen_engine({"provider": "azure"}, cfg.stt_provider), cfg) == ["azure", "sarvam"]


def test_sarvam_stt_takes_the_nodes_model_mode_and_language(settings: Settings) -> None:
    cfg = cfg_for(settings)
    stt, engine = speech.build_stt(cfg, settings, lang("ta"), {"model": "saaras:v4", "mode": "translate"})
    assert engine == "sarvam" and stt._settings.model == "saaras:v4" and str(stt._settings.language) == "ta-IN"
    assert speech.stt_model(cfg, settings, {"model": "saaras:v4"}) == "saaras:v4"
    assert speech.stt_model(cfg, settings, {}) == settings.stt_model


def test_only_saaras_v4_is_told_to_listen_for_our_name_and_only_once_switched_on(settings: Settings) -> None:
    from voice_service.our_name import OUR_NAME

    cfg = cfg_for(settings)
    off, _ = speech.build_stt(cfg, settings, lang("hi"), {"model": "saaras:v4"})
    on = replace(settings, stt_name_hint=True)
    v4, _ = speech.build_stt(cfg, on, lang("hi"), {"model": "saaras:v4"})
    v3, _ = speech.build_stt(cfg, on, lang("hi"), {"model": "saaras:v3"})
    assert off._keyterms is None and v3._keyterms is None
    assert v4._keyterms == [OUR_NAME] == ["Jeffi Stores"]
    assert load_settings({"VOICE_STT_NAME_HINT": "true"}).stt_name_hint and not load_settings({}).stt_name_hint


def test_sarvam_tts_takes_the_nodes_voice_model_and_clamped_speed(settings: Settings) -> None:
    cfg = cfg_for(settings)
    tts, _ = speech.build_tts(cfg, settings, lang("en"), "en", "priya", {"voice": "ritu", "model": "bulbul:v3-beta", "speed": 5})
    assert tts._settings.voice == "ritu" and tts._settings.model == "bulbul:v3-beta" and tts._settings.pace == 2.0
    tts, _ = speech.build_tts(cfg, settings, lang("en"), "en", "priya", {"speed": "fast"})
    assert tts._settings.pace == settings.tts_pace and tts._settings.voice == "priya"


def test_a_model_sarvam_does_not_have_gives_way_to_the_next(settings: Settings) -> None:
    cfg = replace(cfg_for(settings), stt_model="saaras:v4", tts_model="bulbul:v2")
    assert speech.stt_model(cfg, settings, {"model": "saras:v3"}) == "saaras:v4"
    assert speech.sarvam_pick(settings, {"model": "Bulbul 3"}, "ta") == ("bulbul:v4-flash", "nila_ta_customer")
    assert speech.sarvam_pick(replace(settings, tts_model="bulbul:v2"), {}, "ta")[0] == "bulbul:v4-flash"
    # A call with such a name on its nodes still has ears and a voice.
    assert speech.build_stt(cfg, settings, lang("ta"), {"model": "saras:v3"})[1] == "sarvam"
    tts, _ = speech.build_tts(cfg, settings, lang("ta"), "ta", "", {"model": "bulbul:v2"})
    assert tts._settings.model == "bulbul:v4-flash" and tts._init_sample_rate == 8000


def voice_of(cfg: Any, settings: Settings, code: str, persona_voice: str = "", opts: dict[str, Any] | None = None) -> str:
    tts, engine = speech.build_tts(cfg, settings, lang(code), code, persona_voice, opts)
    assert engine == "sarvam"
    return tts._settings.voice


@pytest.mark.parametrize("old", ["anushka", "manisha", "vidya", "arya", "abhilash", "karun", "Hitesh"])
def test_a_voice_only_bulbul_v2_had_gives_way(settings: Settings, old: str) -> None:
    cfg = cfg_for(settings, {"sarvam": {"voices": {"hi": "ritu", "ta": old}}})
    assert voice_of(cfg, settings, "hi", old) == "ritu"  # the persona's: to the one set for the language
    assert voice_of(cfg, settings, "ta", old) == "nila_ta_customer"  # that one too: to the language's default
    assert voice_of(cfg, settings, "en", "", {"voice": old}) == "ishita_en_customer"  # the node's


def test_a_voice_pipecat_does_not_know_is_left_to_sarvam(settings: Settings) -> None:
    assert voice_of(cfg_for(settings), settings, "ta", "gokul") == "gokul"


def test_the_default_voices_are_the_models_own(settings: Settings) -> None:
    from pipecat.services.sarvam.tts import TTS_MODEL_CONFIGS

    from voice_service.pipeline import SUPPORTED_LANGS

    assert set(speech.V3_VOICES) == set(SUPPORTED_LANGS) == set(speech.V4_VOICES) | {"ml"}
    for model in ("bulbul:v3", "bulbul:v3-beta"):
        assert set(speech.V3_VOICES.values()) <= set(TTS_MODEL_CONFIGS[model].speakers)
    assert all(voice.split("_")[1] == code for code, voice in speech.V4_VOICES.items())


@pytest.mark.parametrize(
    ("code", "opts", "wanted", "pick"),
    [
        ("ta-IN", {}, [], ("bulbul:v4-flash", "nila_ta_customer")),
        ("ml-IN", {}, [], ("bulbul:v3", "simran")),  # v4 has nobody who speaks it
        ("ta-IN", {}, ["", "thenmozhi_ta_customer"], ("bulbul:v4-flash", "thenmozhi_ta_customer")),
        ("ta-IN", {}, ["ishita"], ("bulbul:v3", "ishita")),  # a voice says which model speaks
        ("hi-IN", {}, ["nila_ta_customer", "ritu"], ("bulbul:v3", "ritu")),  # she speaks Tamil only
        ("hi-IN", {}, ["ta-IN-PallaviNeural"], ("bulbul:v4-flash", "ritu_hi_customer_warm")),
        ("ta-IN", {"model": "bulbul:v3"}, ["nila_ta_customer"], ("bulbul:v3", "kavya")),
        ("ta-IN", {"model": "bulbul:v3-beta"}, ["ishita"], ("bulbul:v3-beta", "ishita")),
        ("ta-IN", {"model": "bulbul:v4-flash"}, ["ishita"], ("bulbul:v4-flash", "nila_ta_customer")),
        ("ml-IN", {"model": "bulbul:v4-flash"}, [], ("bulbul:v3", "simran")),
    ],
)
def test_the_voice_and_its_model_go_together(
    settings: Settings, code: str, opts: dict[str, Any], wanted: list[str], pick: tuple[str, str]
) -> None:
    assert speech.sarvam_pick(settings, opts, code, *wanted) == pick


def test_only_v3_takes_a_temperature(settings: Settings) -> None:
    cfg = cfg_for(settings)
    v4, _ = speech.build_tts(cfg, settings, lang("ta"), "ta", "")
    v3, _ = speech.build_tts(cfg, settings, lang("ta"), "ta", "ishita")
    assert (v4._settings.model, v3._settings.model) == ("bulbul:v4-flash", "bulbul:v3")
    assert v3._settings.temperature == settings.tts_temperature != v4._settings.temperature


def test_the_settings_pages_model_speaks_when_no_voice_is_named(settings: Settings) -> None:
    cfg = replace(cfg_for(settings), tts_model="bulbul:v3")
    tts, _ = speech.build_tts(cfg, settings, lang("ta"), "ta", "")
    assert (tts._settings.model, tts._settings.voice) == ("bulbul:v3", "kavya")


def test_a_voice_of_another_model_is_logged_once(settings: Settings, caplog: pytest.LogCaptureFixture) -> None:
    speech._warn_of_voice.cache_clear()
    with caplog.at_level(logging.WARNING, logger="voice.speech"):
        for _ in range(3):
            assert speech.sarvam_pick(settings, None, "ta-IN", "anushka", "") == ("bulbul:v4-flash", "nila_ta_customer")
    (line,) = [r for r in caplog.records if r.name == "voice.speech"]
    assert line.fields == {"voice": "anushka", "language": "ta"}  # type: ignore[attr-defined]


@pytest.mark.parametrize("engine", ["sarvam", "azure"])
def test_a_voice_that_goes_silent_is_given_up_after_two_lines(settings: Settings, engine: str) -> None:
    tts, _ = speech.build_tts(cfg_for(settings, AZURE, **AZ), settings, lang("hi"), "hi", "", {"provider": engine})
    assert tts._max_consecutive_zero_audio_contexts == speech.SILENT_LINES == 2


def test_azure_tts_takes_the_nodes_voice_and_language(settings: Settings) -> None:
    cfg = cfg_for(settings, AZURE, **AZ)
    tts, engine = speech.build_tts(cfg, settings, lang("en"), "en", "priya", {"provider": "azure", "voice": "hi-IN-MadhurNeural"})
    assert engine == "azure" and tts._settings.voice == "hi-IN-MadhurNeural"
    # a Sarvam speaker named on the node never reaches Azure: the language's voice is used
    tts, _ = speech.build_tts(cfg, settings, lang("ta"), "ta", "", {"provider": "azure", "voice": "ritu"})
    assert tts._settings.voice == "ta-IN-PallaviNeural"


def test_a_node_that_names_azure_falls_back_to_sarvam_when_azure_cannot_start(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    real = speech._build_tts

    def boom(engine: str, *a: Any) -> Any:
        if engine == "azure":
            raise RuntimeError("azure refused")
        return real(engine, *a)

    monkeypatch.setattr(speech, "_build_tts", boom)
    cfg = cfg_for(settings, AZURE, **AZ)
    assert speech.build_tts(cfg, settings, lang("hi"), "hi", "", {"provider": "azure"})[1] == "sarvam"
    assert speech.build_tts(cfg, settings, lang("hi"), "hi", "", {})[1] == "sarvam"
