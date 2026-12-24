"""The greeting, made while the phone rings: its audio, in the call's own voice, and the turn-taking models, so that on
pick-up the first words wait for no provider and no model.

CallService starts it beside the session fetch (`prepare`), for placed and incoming calls. What failed or isn't ready is
done when the call runs, as if nothing had been tried: the greeting is then spoken live. One of the two says it, never both
and never neither. It lives on the call's runtime only; a call nobody answers drops it.

It also says when to start speaking (conversation.GreetingCue), which words it has answered itself (`answers`), and logs
where the time went, one line per call.
"""

from __future__ import annotations

import asyncio
import base64
import io
import re
import time
import unicodedata
import wave
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from .calls import Call
from .conversation import GreetingCue
from .log import get_logger

if TYPE_CHECKING:
    import httpx

    from .config import Settings
    from .controller import Session
    from .provider_config import VoiceConfig

log = get_logger("voice.greeting")

LINE_RATE = 8000  # what the telephony transports play
MAKE_TIMEOUT_S = 10.0
LOAD_WAIT_S = 2.0
SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech"
AZURE_TTS_URL = "https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"

OVERLAP_S = 0.5  # said this early in the greeting, it was said without hearing any of it
WRITTEN_S = 4.0  # this far into the greeting, everything said before it has been transcribed
START_S = 3.5  # Pipecat gives a line up when no audio has come for 3 s; the rest is for audio that came just in time
GIVE_UP_S = 30.0  # from the line opening, whatever holds it up

# A hello as the speech-to-text writes it, in the languages we call in.
HELLOS = frozenset(
    unicodedata.normalize("NFC", w)
    for w in (
        "hello helo hallo halo hullo hi hey namaste namaskar namaskaram vanakkam "
        "हेलो हैलो हलो हॅलो नमस्ते नमस्कार ஹலோ ஹெலோ வணக்கம் హలో హెలో నమస్తే నమస్కారం ಹಲೋ ಹೆಲೋ ನಮಸ್ತೆ ನಮಸ್ಕಾರ "
        "ഹലോ ഹെലോ നമസ്കാരം হ্যালো হেলো নমস্কার নমস্তে હેલો હલો નમસ્તે નમસ્કાર"
    ).split()
)
_BETWEEN_WORDS = re.compile(r"[\s,.!?;:।॥…'\"“”‘’()–—-]+")


def only_hello(text: str) -> bool:
    words = [w for w in _BETWEEN_WORDS.split(unicodedata.normalize("NFC", text.lower())) if w]
    return bool(words) and all(w in HELLOS for w in words)


@dataclass(frozen=True)
class ReadyAudio:
    text: str
    engine: str
    pcm: bytes  # 16-bit mono at LINE_RATE


async def make_audio(http: httpx.AsyncClient, cfg: VoiceConfig, settings: Settings, session: Session, call: Call) -> ReadyAudio:
    """The greeting as the call itself would speak it: engine, model, voice, language, speed. Its characters are spent once
    the provider is asked, whether or not anyone waits for the answer; a request that failed gives them back."""
    from .pipeline import call_tts

    tts, engine, row = call_tts(cfg, settings, session)  # built for its settings: this one never connects
    speech = azure_speech if engine == "azure" else sarvam_speech
    spend(call, row, len(session.greeting))
    try:
        pcm = await speech(http, cfg, tts, session.greeting)
        if not pcm:
            raise ValueError("no audio")
    except Exception:
        spend(call, row, -len(session.greeting))
        raise
    return ReadyAudio(session.greeting, engine, pcm)


def spend(call: Call, row: dict[str, Any], chars: int) -> None:
    """Into the call's speech usage: `row`, until the pipeline has put its own there."""
    used = call.usage.setdefault("tts", row)
    used["chars"] += chars
    if used is row and not row["chars"]:
        del call.usage["tts"]


async def sarvam_speech(http: httpx.AsyncClient, cfg: VoiceConfig, tts: Any, text: str) -> bytes:
    st = tts._settings
    body = {
        "text": text,
        "target_language_code": st.language,
        "speaker": st.voice,
        "model": st.model,
        "pace": st.pace,
        "enable_preprocessing": st.enable_preprocessing,
        "speech_sample_rate": LINE_RATE,
    }
    for k in ("pitch", "loudness", "temperature"):
        if getattr(tts._config, f"supports_{k}") and getattr(st, k) is not None:
            body[k] = getattr(st, k)
    r = await http.post(SARVAM_TTS_URL, headers={"api-subscription-key": cfg.sarvam_api_key}, json=body, timeout=MAKE_TIMEOUT_S)
    r.raise_for_status()
    return wav_pcm(r.json()["audios"])


async def azure_speech(http: httpx.AsyncClient, cfg: VoiceConfig, tts: Any, text: str) -> bytes:
    r = await http.post(
        AZURE_TTS_URL.format(region=cfg.azure_region),
        headers={
            "Ocp-Apim-Subscription-Key": cfg.azure_api_key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "raw-8khz-16bit-mono-pcm",
        },
        content=tts._construct_ssml(text).encode(),
        timeout=MAKE_TIMEOUT_S,
    )
    r.raise_for_status()
    return r.content


def wav_pcm(parts: list[str]) -> bytes:
    """The samples of base64 WAV files that follow each other."""
    pcm = b""
    for part in parts:
        with wave.open(io.BytesIO(base64.b64decode(part))) as w:
            # Another rate would tie the call's one output resampler to it and break the lines after this one.
            if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, LINE_RATE):
                raise ValueError("not 16-bit mono audio at the line rate")
            pcm += w.readframes(w.getnframes())
    return pcm


@dataclass
class Greeting:
    """One call's greeting, from the first ring to its first word. A new one has nothing ready and waits for nothing."""

    call: Call | None = None
    cue: GreetingCue = field(default_factory=GreetingCue)
    over: bool = False  # the call is ending: don't start it any more
    broken: bool = False  # its voice broke off: the recording notice may not have been heard
    models: dict[str, Any] = field(default_factory=dict)  # "pipeline": (VAD, Smart Turn) | "live": VAD
    live: Any = None  # gateway_live.LiveAhead, asked for the greeting and holding what the model says
    live_refused: str | None = None  # why there is none
    source: str | None = None  # "ready" (made ahead) | "live"
    made_ms: int | None = None
    # Monotonic times.
    picked_up_at: float | None = None
    opened_at: float | None = None
    pipeline_at: float | None = None
    due_at: float | None = None
    queued_at: float | None = None
    started_at: float | None = None
    finished_at: float | None = None
    _answered: str | None = None
    _changed: asyncio.Event = field(default_factory=asyncio.Event)
    _live_tried: asyncio.Event = field(default_factory=asyncio.Event)
    _voice: asyncio.Task[ReadyAudio | None] | None = None
    _loading: asyncio.Task[None] | None = None
    _closing: asyncio.Task[None] | None = None
    _logged: bool = False

    # ── while it rings ──

    async def _make(self, cfg: VoiceConfig, s: Settings, session_task: asyncio.Task[Session], http: httpx.AsyncClient) -> ReadyAudio | None:
        """One attempt; None (and a warning) leaves the greeting to be spoken live."""
        from .live_engine import live_wanted

        try:
            session = await asyncio.shield(session_task)
            if not session.greeting.strip():
                return None
            if live_wanted(session):
                await self._hold_live(s, session)  # comes back only when there is no such session: the pipeline takes the call
                self._live_tried.set()
            t0 = time.monotonic()
            audio = await make_audio(http, cfg, s, session, self.call)
        except Exception as e:  # noqa: BLE001
            status = getattr(getattr(e, "response", None), "status_code", None)
            log.warning("greeting not prepared, it will be spoken live", callId=self.call.call_id, error=type(e).__name__, status=status)
            return None
        finally:
            self._live_tried.set()
        self.made_ms = round((time.monotonic() - t0) * 1000)
        return audio

    async def _hold_live(self, s: Settings, session: Session) -> None:
        """Opens the call's Gemini Live session, asks it for the greeting and holds both until the call takes them
        (take_live cancels the wait). Returns when it was refused, or lost while the phone still rang."""
        from websockets.exceptions import ConnectionClosed

        from . import live_engine as le
        from .gateway_live import LiveAhead, close_reason

        client, self.live_refused = await le.connect(self.call, s, session, LiveAhead)
        if client is None:
            return
        self.live = client
        try:
            await client.text(le.GREETING_PROMPT.format(text=session.greeting))
        except ConnectionClosed:
            pass  # closed() reports it
        self._live_tried.set()
        await client.closed()
        self.live, self.live_refused = None, close_reason(client.close_code)
        le.count_live(self.call.usage, client.final_usage)

    async def _load(self, s: Settings, session_task: asyncio.Task[Session]) -> None:
        """This call's own turn-taking models (ONNX sessions), loaded off the event loop."""
        from . import live_engine as le
        from . import pipeline as pl

        try:
            session = await asyncio.shield(session_task)
            kind, load = ("live", le.live_vad) if le.live_wanted(session) else ("pipeline", pl.turn_models)
            self.models[kind] = await asyncio.to_thread(load, s)
        except Exception as e:  # noqa: BLE001
            log.warning("turn models not loaded ahead", callId=self.call.call_id, error=type(e).__name__)

    # ── when it is picked up ──

    def open(self, now: float, s: Settings, picked_up_at: float) -> None:
        """The media stream is open: the wait for the right moment starts."""
        self.opened_at, self.picked_up_at = now, picked_up_at
        self.cue = GreetingCue(s.greeting_delay_s, s.greeting_pause_s, s.greeting_max_wait_s, s.turn_silence_s, opened_at=now)

    async def loaded(self) -> None:
        """Lets models still loading finish rather than load them twice."""
        if self._loading is not None:
            await asyncio.wait({self._loading}, timeout=LOAD_WAIT_S)

    def heard(self, voice: bool, now: float) -> None:
        """The next window of the caller's audio, with a voice in it or not (speech_services.CallVAD)."""
        if self.cue.on_window(voice, now):
            self._changed.set()

    async def my_turn(self) -> bool:
        """Waits for the moment to start speaking; False when the call ends first."""
        self.cue.listening_at = time.monotonic()
        while not self.over:
            left = self.cue.wait_s(time.monotonic())
            if left <= 0:
                self.due_at = time.monotonic()
                return True
            self._changed.clear()
            try:
                await asyncio.wait_for(self._changed.wait(), left)
            except TimeoutError:
                pass
        return False

    async def take_audio(self, engine: str, grace_s: float) -> ReadyAudio | None:
        """The audio, if it is there within `grace_s`. None: speak it live; audio still being made is dropped."""
        if self._voice is None:
            return None
        await asyncio.wait({self._voice}, timeout=grace_s)
        if not self._voice.done() or self._voice.cancelled():
            self._voice.cancel()
            return None
        audio = self._voice.result()
        return audio if audio is not None and audio.engine == engine else None

    async def take_live(self) -> tuple[Any, str | None]:
        """The Live session holding its greeting, or None and why; (None, None): none was tried."""
        if self._voice is None:
            return None, None
        if not self._voice.done():
            await self._live_tried.wait()
        if self.live is not None:
            self._voice.cancel()  # it only watched over the session
        return self.live, self.live_refused

    def started(self, now: float) -> None:
        """Its first audio went out."""
        if self.started_at is None:
            self.started_at = now
            self._changed.set()
            self.log_timing()

    @property
    def to_come(self) -> bool:
        """The line is open and it hasn't been heard yet: nothing else may be said."""
        return self.opened_at is not None and self.started_at is None

    async def under_way(self) -> bool:
        """Waits until it is heard; False when it won't be."""
        while self.started_at is None and not self.over and not self.lost(time.monotonic()):
            self._changed.clear()
            try:
                await asyncio.wait_for(self._changed.wait(), START_S)
            except TimeoutError:
                pass
        return self.started_at is not None

    def lost(self, now: float) -> bool:
        """It had its turn and no audio came for it, or its turn never came."""
        if self.started_at is not None:
            return False
        no_sound = self.queued_at is not None and now - self.queued_at >= START_S
        return no_sound or (self.opened_at is not None and now - self.opened_at >= GIVE_UP_S)

    def answers(self, said: str, now: float) -> bool:
        """It is the reply to `said`, all they have said so far: they said it before it began, whatever it was, or only
        hello over it. The model's own would play right behind it, two turns in a row. For the same words the answer
        stays yes, whoever asks (ReplyHold, and the observer that would miss the reply), and in either order."""
        if said == self._answered:
            return True
        if self.finished_at is not None or self.lost(now) or not (self._came_first(now) or only_hello(said)):
            return False
        self._answered = said
        return True

    def _came_first(self, now: float) -> bool:
        """They spoke before it began and not since. Words written down late may be newer than the voice detection knows."""
        if self.started_at is None:
            return True
        until = self.cue.spoke_until
        return until is not None and until <= self.started_at + OVERLAP_S and now <= self.started_at + WRITTEN_S

    # ── the end ──

    def stop(self) -> None:
        """The call is ending: a greeting that hasn't started won't."""
        self.over = True
        self._changed.set()

    async def close(self) -> None:
        """The call is over, or nobody answered: what is still being made is dropped, and its Live session (closed already
        when the call used it) ends, with what it spent. Every caller waits for the one closing."""
        if self._closing is None:
            self._closing = asyncio.ensure_future(self._close())
        await asyncio.shield(self._closing)

    async def _close(self) -> None:
        self.stop()
        client, self.live = self.live, None
        for t in (self._voice, self._loading):
            if t is not None:
                t.cancel()
        if client is not None:
            from .live_engine import count_live

            await client.close()
            count_live(self.call.usage, client.final_usage)

    def log_timing(self) -> None:
        """Where the time before the first word went, in ms from the line opening. Once per call."""
        if self._logged or self.opened_at is None:
            return
        self._logged = True
        opened = self.opened_at

        def ms(t: float | None) -> int | None:
            return None if t is None else round((t - opened) * 1000)

        log.info(
            "greeting timing", callId=self.call.call_id if self.call else None, pickedUpMs=ms(self.picked_up_at),
            pipelineStartedMs=ms(self.pipeline_at), helloEndedMs=ms(self.cue.hello_ended_at), dueMs=ms(self.due_at),
            greetingStartedMs=ms(self.started_at), audio=self.source, madeMs=self.made_ms,
        )


def prepare(call: Call, cfg: VoiceConfig, settings: Settings, session_task: asyncio.Task[Session], http: httpx.AsyncClient) -> Greeting:
    """Starts making this call's greeting; the audio waits for the session, which says what to say and in which voice."""
    g = Greeting(call=call)
    g._voice = asyncio.ensure_future(g._make(cfg, settings, session_task, http))
    g._loading = asyncio.ensure_future(g._load(settings, session_task))
    return g
