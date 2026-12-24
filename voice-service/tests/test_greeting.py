"""The greeting made while the phone rings (greeting.py): its audio from each speech provider, the moment to say it, what
happens when it isn't ready, what it costs, and a whole call over a local socket. The providers are faked."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import socket
import time
import wave
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import replace
from itertools import count
from typing import Any
from unittest.mock import MagicMock

import httpx
import pytest
import uvicorn
from conftest import FakeController, FakeTransport, make_session
from test_app import StaticConfig
from test_inbound import CALLER, InboundController
from test_routing import EXOTEL_HANDSHAKE
from test_speech import AZ, AZURE, cfg_for
from websockets.asyncio.client import connect

from voice_service import greeting
from voice_service import pipeline as pl
from voice_service.app import create_app
from voice_service.calls import Call
from voice_service.config import Settings
from voice_service.controller import Session
from voice_service.conversation import WINDOW_S
from voice_service.greeting import START_S, WRITTEN_S, Greeting, ReadyAudio, only_hello
from voice_service.provider_config import merge
from voice_service.service import CallService

prepare, turn_models = greeting.prepare, pl.turn_models  # the real ones: fixtures replace them while a test runs

GREETING = make_session().greeting
PCM = b"".join(n.to_bytes(2, "little") for n in range(2400))  # 0.3 s, no two samples alike
LOUD, SILENT = (b"\x40\x1f" * 10 + b"\xc0\xe0" * 10) * 8, bytes(320)  # 20 ms on the line
SARVAM_ROW = {"provider": "sarvam", "model": "bulbul:v3", "chars": len(GREETING)}
SOON = 30.0  # only a limit: the first test of a run imports Pipecat here


@pytest.fixture(autouse=True)
def no_models(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pl, "turn_models", lambda _s: ("vad", "smart-turn"))


@pytest.fixture
def made_for_real(monkeypatch: pytest.MonkeyPatch) -> None:
    """The call service prepares greetings again (conftest.py turns that off)."""
    monkeypatch.setattr(greeting, "prepare", prepare)


def wav(pcm: bytes = PCM, rate: int = 8000, channels: int = 1) -> str:
    """Audio as Sarvam sends it: a WAV file in base64."""
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return base64.b64encode(out.getvalue()).decode()


class Provider:
    """Sarvam's and Azure's text-to-speech behind the service's HTTP client: PCM, unless `answer` or `hangs` says else."""

    def __init__(self, answer: httpx.Response | Exception | None = None, hangs: bool = False) -> None:
        self.answer = answer
        self.hangs = hangs
        self.asked: list[httpx.Request] = []
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))

    async def handle(self, request: httpx.Request) -> httpx.Response:
        self.asked.append(request)
        if self.hangs:
            await asyncio.Event().wait()
        if isinstance(self.answer, Exception):
            raise self.answer
        if self.answer is not None:
            return self.answer
        if "microsoft" in request.url.host:
            return httpx.Response(200, content=PCM)
        return httpx.Response(200, json={"audios": [wav()]})


async def until(ready: Callable[[], Any]) -> None:
    async with asyncio.timeout(SOON):
        while not ready():
            await asyncio.sleep(0.01)


def ring(settings: Settings, provider: Provider, cfg: Any = None, **session: Any) -> Greeting:
    """The greeting of a call that has just started ringing."""

    async def get_session() -> Session:
        return make_session(**session)

    call = Call(call_id="c1", to=CALLER, from_="", language="hi", provider="exotel")
    return prepare(call, cfg or merge(None, settings), settings, asyncio.ensure_future(get_session()), provider.http)


# ── its audio ──


async def test_sarvam_makes_it_with_the_calls_own_voice_and_settings(settings: Settings) -> None:
    provider = Provider()
    g = ring(settings, provider, speech={"tts": {"voice": "ritu", "speed": 1.3, "language": "en"}})
    assert await g.take_audio("sarvam", SOON) == ReadyAudio(GREETING, "sarvam", PCM)
    (request,) = provider.asked
    assert request.url == "https://api.sarvam.ai/text-to-speech"
    assert request.headers["api-subscription-key"] == "sarvam-test"
    assert json.loads(request.content) == {
        "text": GREETING, "target_language_code": "en-IN", "speaker": "ritu", "model": "bulbul:v3", "pace": 1.3,
        "temperature": settings.tts_temperature, "enable_preprocessing": True, "speech_sample_rate": 8000,
    }
    assert g.call is not None and g.call.usage == {"tts": SARVAM_ROW}


async def test_azure_makes_it_in_the_languages_voice(settings: Settings) -> None:
    provider = Provider()
    cfg = cfg_for(settings, {**AZURE, "speech": {"ttsProvider": "azure"}}, **AZ)
    g = ring(settings, provider, cfg, greeting="Namaste & welcome!")
    assert await g.take_audio("azure", SOON) == ReadyAudio("Namaste & welcome!", "azure", PCM)
    (request,) = provider.asked
    assert request.url == "https://centralindia.tts.speech.microsoft.com/cognitiveservices/v1"
    assert request.headers["ocp-apim-subscription-key"] == "fake-azure-key"
    assert request.headers["x-microsoft-outputformat"] == "raw-8khz-16bit-mono-pcm"
    assert b"name='hi-IN-SwaraNeural'" in request.content and b">Namaste &amp; welcome!<" in request.content
    assert g.call is not None and g.call.usage == {"tts": {"provider": "azure", "model": "*", "chars": 18}}


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(500),
        httpx.Response(200, text="busy"),
        httpx.Response(200, json={"audios": []}),
        httpx.Response(200, json={"audios": [wav(channels=2)]}),
        httpx.Response(200, json={"audios": [wav(rate=24000)]}),
        httpx.ConnectError("no route"),
    ],
    ids=["refused", "not json", "empty", "stereo", "another rate", "unreachable"],
)
async def test_a_failure_is_logged_and_leaves_it_to_be_spoken_live(
    settings: Settings, caplog: pytest.LogCaptureFixture, answer: Any
) -> None:
    with caplog.at_level(logging.INFO, logger="voice.greeting"):
        g = ring(settings, Provider(answer))
        assert await g.take_audio("sarvam", SOON) is None
    lines = [(r.levelname, r.getMessage()) for r in caplog.records if r.name == "voice.greeting"]
    assert lines == [("WARNING", "greeting not prepared, it will be spoken live")]
    assert g.call is not None and g.call.usage == {}


async def test_audio_that_is_late_is_dropped_and_not_charged(settings: Settings) -> None:
    g = ring(settings, Provider(hangs=True))
    assert await g.take_audio("sarvam", 0.05) is None
    await until(lambda: g._voice.done())  # type: ignore[union-attr]
    assert g._voice.cancelled()  # type: ignore[union-attr]
    assert g.call is not None and g.call.usage == {}


async def test_audio_in_the_other_engines_voice_is_not_played(settings: Settings) -> None:
    assert await ring(settings, Provider()).take_audio("azure", SOON) is None


async def test_no_greeting_asks_for_nothing(settings: Settings) -> None:
    provider = Provider()
    assert await ring(settings, provider, greeting="  ").take_audio("sarvam", SOON) is None
    assert provider.asked == []


# ── the moment ──


async def test_it_waits_for_their_hello_and_a_short_pause(settings: Settings) -> None:
    s = replace(settings, greeting_delay_s=0.02, greeting_pause_s=0.05, greeting_max_wait_s=30.0, turn_silence_s=0.0)
    g = Greeting()
    g.open(time.monotonic(), s, time.monotonic())

    def speak() -> None:
        for _ in range(40):
            g.heard(True, time.monotonic())

    speak()
    turn = asyncio.ensure_future(g.my_turn())
    await asyncio.sleep(0.15)
    assert not turn.done()  # past the delay, but they are speaking
    speak()
    g.heard(False, time.monotonic())
    assert await asyncio.wait_for(turn, 5) is True
    assert g.due_at is not None and g.cue.stopped_at is not None and g.due_at >= g.cue.stopped_at + s.greeting_pause_s


async def test_a_call_that_ends_first_is_not_greeted(settings: Settings) -> None:
    g = Greeting()
    g.open(time.monotonic(), replace(settings, greeting_delay_s=30.0), time.monotonic())
    turn = asyncio.ensure_future(g.my_turn())
    await asyncio.sleep(0)
    g.stop()
    assert await asyncio.wait_for(turn, 5) is False


def test_one_line_says_where_the_time_went(settings: Settings, caplog: pytest.LogCaptureFixture) -> None:
    g = Greeting(call=Call(call_id="c1", to=CALLER, from_="", language="hi", provider="exotel"))
    g.open(100.0, settings, 99.7)
    for window in range(1, 19):
        g.heard(window <= 3, 100 + window * WINDOW_S)
    g.pipeline_at, g.due_at, g.source, g.made_ms = 100.05, 100.88, "ready", 640
    with caplog.at_level(logging.INFO, logger="voice.greeting"):
        g.started(100.93)
        g.started(101.0)
        g.log_timing()
    (line,) = [r for r in caplog.records if r.name == "voice.greeting"]
    assert line.getMessage() == "greeting timing"
    assert line.fields == {  # type: ignore[attr-defined]
        "callId": "c1", "pickedUpMs": -300, "pipelineStartedMs": 50, "helloEndedMs": 96, "dueMs": 880, "greetingStartedMs": 930,
        "audio": "ready", "madeMs": 640,
    }


# ── whether it was the answer ──


def said_by(settings: Settings, *spells: tuple[bool, float]) -> Greeting:
    """The line opened at 100 s and the greeting started at 102: (a voice?, until when) as the voice detection heard it."""
    g = Greeting()
    g.open(100.0, settings, 100.0)
    at = 100.0
    for voice, until_s in spells:
        while at + WINDOW_S <= until_s:
            at += WINDOW_S
            g.heard(voice, at)
    g.queued_at, g.started_at = 101.9, 102.0
    return g


@pytest.mark.parametrize(
    ("text", "hello"),
    [("Hello?", True), ("hello, hello", True), ("ஹலோ? ஹலோ?", True), ("வணக்கம்.", True), ("हैलो।", True), ("నమస్కారం", True),
     ("ಹಲೋ", True), ("ഹലോ", True), ("হ্যালো", True), ("હેલો", True), ("हॅलो", True), ("", False), ("Yes", False),
     ("Hello, who is this?", False), ("ஹலோ, சொல்லுங்க", False), ("हाँ हैलो", False)],
)
def test_a_hello_in_every_language_and_nothing_else(text: str, hello: bool) -> None:
    assert only_hello(text) is hello


def test_it_answers_whatever_they_said_before_it_began(settings: Settings) -> None:
    waiting = Greeting()
    assert waiting.answers("Who is this?", 101.0)  # still to come
    g = said_by(settings, (False, 100.2), (True, 101.3), (False, 104.0))
    assert g.answers("Hello, who is this?", 103.4)  # written down once it plays
    assert not said_by(settings, (True, 101.3), (False, 107.0)).answers("Yes, tell me", 102.0 + WRITTEN_S + 0.1)  # too late to be that
    assert not said_by(settings, (True, 101.3), (False, 103.0), (True, 103.6)).answers("Hello, yes, tell me", 104.0)  # they went on
    assert not said_by(settings, (False, 104.0)).answers("Yes", 104.0)  # words the voice detection never heard


def test_it_answers_a_hello_said_over_it_but_nothing_more(settings: Settings) -> None:
    over = [(True, 101.0), (False, 105.0), (True, 105.5), (False, 106.5)]
    assert said_by(settings, *over).answers("Hello? Hello?", 106.5)
    g = said_by(settings, *over)
    assert not g.answers("Hello? Yes, speaking.", 106.5)
    g.finished_at = 110.0
    assert not g.answers("Hello? Hello?", 111.0)  # it is over: they are asking again


def test_the_same_words_get_the_same_answer_later(settings: Settings) -> None:
    g = said_by(settings, (True, 101.0), (False, 103.0))
    assert g.answers("Hello?", 103.0)
    g.finished_at = 103.1
    assert g.answers("Hello?", 103.2) and not g.answers("Hello? Yes.", 105.0)


def test_a_greeting_that_never_starts_answers_nothing(settings: Settings) -> None:
    g = said_by(settings, (True, 101.0), (False, 103.0))
    g.started_at = None
    assert g.answers("Hello?", 101.8 + START_S)
    assert not g.answers("Hello? Hello?", 102.0 + START_S)


def test_it_is_lost_when_its_turn_brings_no_sound(settings: Settings) -> None:
    g = said_by(settings)
    assert not g.lost(200.0)  # it started
    g.started_at = None
    assert not g.lost(101.8 + START_S) and g.lost(102.0 + START_S)
    g.queued_at = None
    assert not g.lost(200.0)  # its turn hasn't come


# ── in a call ──


class Line(FakeTransport):
    """Exotel, with its own format on the media socket."""

    def serializer(self, stream_id: str, provider_call_id: str) -> Any:
        return self._exo.serializer(stream_id, provider_call_id)


class SlowController(FakeController):
    """Takes no `answered` until `release` is set, as when it is busy or out of reach."""

    def __init__(self) -> None:
        super().__init__()
        self.release = asyncio.Event()

    async def post_event(self, call_id: str, type_: str, data: dict[str, Any] | None = None, **kw: Any) -> bool:
        if type_ == "answered":
            await self.release.wait()
        return await super().post_event(call_id, type_, data, **kw)


def service(settings: Settings, provider: Provider, controller: Any, cfg: Any = None) -> CallService:
    line = Line()
    return CallService(
        settings, controller, StaticConfig(cfg or merge(None, settings)), http=provider.http,  # type: ignore[arg-type]
        transport_factory=lambda _cfg, _http: line,
    )


BUSY = {"CallSid": "PCID-call-1", "EventType": "terminal", "Status": "busy"}
COMPLETED = {"CallSid": "PCID-call-1", "EventType": "terminal", "Status": "completed", "ConversationDuration": "3"}


@pytest.mark.parametrize("incoming", [False, True], ids=["placed", "incoming"])
async def test_the_audio_and_the_models_are_there_before_the_line_opens(
    settings: Settings, made_for_real: None, incoming: bool
) -> None:
    svc = service(settings, Provider(), InboundController())
    if incoming:
        call = (await svc.accept_inbound("exotel", "EX-1", CALLER, settings.exotel_caller_id)).call
    else:
        await svc.place("call-1", CALLER, settings.exotel_caller_id, "hi")
        call = svc.registry.get("call-1")
    assert call is not None
    g = svc.runtimes[call.call_id].greeting
    await until(lambda: g._voice.done() and g._loading.done())  # type: ignore[union-attr]
    assert call.stream_started_at is None
    assert await g.take_audio("sarvam", 0) == ReadyAudio(GREETING, "sarvam", PCM)
    assert g.models == {"pipeline": ("vad", "smart-turn")}


async def test_the_call_does_not_wait_for_its_answered_event_but_its_other_events_do(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def talk(_ws: Any, prt: Any, _serializer: Any) -> None:
        asyncio.ensure_future(prt.deps.post_event("transcript", {"turns": []}))  # the way a tick sends it

    monkeypatch.setattr(pl, "run_pipeline", talk)
    ctl = SlowController()
    svc = service(settings, Provider(), ctl)
    await svc.place("call-1", CALLER, settings.exotel_caller_id, "hi")
    call = svc.registry.get("call-1")
    assert call is not None
    await asyncio.wait_for(svc.run_stream(MagicMock(), call, "S1"), SOON)
    ending = asyncio.ensure_future(svc.on_status("call-1", COMPLETED))
    await asyncio.sleep(0.01)
    assert call.pipeline_done and not ending.done() and ctl.types("call-1") == ["ringing"]
    ctl.release.set()
    await asyncio.wait_for(ending, SOON)
    assert ctl.types("call-1") == ["ringing", "answered", "transcript", "ended"]


async def test_a_call_nobody_takes_reports_what_its_greeting_cost(settings: Settings, made_for_real: None) -> None:
    ctl = FakeController()
    svc = service(settings, Provider(), ctl)
    await svc.place("call-1", CALLER, settings.exotel_caller_id, "hi")
    g = svc.runtimes["call-1"].greeting
    await until(lambda: g._voice.done())  # type: ignore[union-attr]
    await svc.on_status("call-1", BUSY)
    assert ctl.types("call-1") == ["ringing", "busy"] and ctl.events[-1][2]["usage"] == {"tts": SARVAM_ROW}


async def test_a_call_nobody_takes_drops_a_greeting_still_being_made(settings: Settings, made_for_real: None) -> None:
    ctl, provider = FakeController(), Provider(hangs=True)
    svc = service(settings, provider, ctl)
    await svc.place("call-1", CALLER, settings.exotel_caller_id, "hi")
    g = svc.runtimes["call-1"].greeting
    await until(lambda: provider.asked)
    await asyncio.gather(svc.on_status("call-1", BUSY), g.close())  # the watchdog may be ending the call as well
    await until(lambda: g._voice.done())  # type: ignore[union-attr]
    assert g._voice.cancelled()  # type: ignore[union-attr]
    assert ctl.types("call-1") == ["ringing", "busy"] and "usage" not in ctl.events[-1][2]


@asynccontextmanager
async def serving(settings: Settings, svc: CallService) -> AsyncIterator[str]:
    """The app on a local port, for the provider's media socket."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind(("127.0.0.1", 0))
    server = uvicorn.Server(
        uvicorn.Config(create_app(settings, svc, manage=False), log_config=None, access_log=False, lifespan="off",
                       timeout_graceful_shutdown=2)
    )
    running = asyncio.ensure_future(server.serve(sockets=[sock]))
    try:
        await until(lambda: server.started)
        yield f"ws://127.0.0.1:{sock.getsockname()[1]}"
    finally:
        server.should_exit = True
        await asyncio.gather(running, return_exceptions=True)


async def next_audio(phone: Any) -> bytes:
    while True:
        m = json.loads(await phone.recv())
        if m["event"] == "media":
            return base64.b64decode(m["media"]["payload"])


@pytest.fixture
def mute_services(monkeypatch: pytest.MonkeyPatch, made_for_real: None) -> None:
    """The real pipeline and models, with speech services that never answer."""
    from pipecat.services.azure import tts as azure
    from pipecat.services.sarvam.stt import SarvamSTTService
    from pipecat.services.sarvam.tts import SarvamTTSService

    async def never(_service: Any) -> None:
        await asyncio.Event().wait()

    monkeypatch.setattr(SarvamSTTService, "_connect", never)
    monkeypatch.setattr(SarvamTTSService, "_connect", never)
    monkeypatch.setattr(azure, "SpeechConfig", MagicMock())
    monkeypatch.setattr(azure, "SpeechSynthesizer", MagicMock())
    monkeypatch.setattr(pl, "turn_models", turn_models)


@pytest.mark.parametrize("engine", ["sarvam", "azure"])
async def test_a_call_opens_with_it_before_the_controller_or_a_speech_service_answers(
    settings: Settings, mute_services: None, engine: str
) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    cfg = cfg_for(s, {**AZURE, "speech": {"sttProvider": "sarvam", "ttsProvider": engine}}, **AZ)
    ctl, provider = SlowController(), Provider()
    svc = service(s, provider, ctl, cfg)
    async with asyncio.timeout(60), serving(s, svc) as url:
        await svc.place("call-1", CALLER, s.exotel_caller_id, "hi")
        call, rt = svc.registry.get("call-1"), svc.runtimes["call-1"]
        await until(lambda: rt.greeting._voice.done() and rt.greeting._loading.done())  # type: ignore[union-attr]
        async with connect(f"{url}/ws/exotel?k=wk") as phone:
            for m in EXOTEL_HANDSHAKE:
                await phone.send(json.dumps(m))
            heard = await next_audio(phone)
            assert not rt.pipeline_rt.gate.open  # nothing is recorded yet
            while PCM not in heard:
                heard += await next_audio(phone)
            assert ctl.types("call-1") == ["ringing"]
            await until(lambda: rt.pipeline_rt.gate.open)  # it has played to the end
            ctl.release.set()
        await until(lambda: call.pipeline_done)  # type: ignore[union-attr]
        await svc.on_status("call-1", COMPLETED)
    events = ctl.types("call-1")
    assert events[:2] == ["ringing", "answered"] and events.count("answered") == 1 and events[-1] == "ended"
    data = ctl.events[-1][2]
    assert [t["text"] for t in data["transcript"]] == [GREETING]
    assert data["usage"]["tts"]["chars"] == len(GREETING) and len(provider.asked) == 1
    assert data["metrics"]["greetingDelayMs"] >= 50 and data["metrics"]["helloReplyMs"] is None


async def test_the_model_answers_what_follows_the_hello(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, mute_services: None
) -> None:
    from pipecat.frames.frames import TranscriptionFrame
    from pipecat.services.anthropic.llm import AnthropicLLMService
    from pipecat.services.sarvam.stt import SarvamSTTService

    ears: list[Any] = []
    asked: list[list[str]] = []

    async def listening(stt: Any) -> None:
        ears.append(stt)
        await asyncio.Event().wait()

    async def ask(_llm: Any, context: Any) -> None:
        asked.append([m["content"] for m in context.messages if m["role"] == "user"])

    async def hold_the_line(phone: Any) -> None:
        while True:
            await phone.recv()

    monkeypatch.setattr(SarvamSTTService, "_connect", listening)
    monkeypatch.setattr(AnthropicLLMService, "_process_context", ask)
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = FakeController(make_session(greeting="Good morning! Is this Kumar Stores?"))
    svc = service(s, Provider(httpx.Response(200, json={"audios": [wav(PCM * 10)]})), ctl)  # 3 s, longer than a turn takes to end
    async with asyncio.timeout(60), serving(s, svc) as url:
        await svc.place("call-1", CALLER, s.exotel_caller_id, "hi")
        call, rt = svc.registry.get("call-1"), svc.runtimes["call-1"]
        await until(lambda: rt.greeting._voice.done() and rt.greeting._loading.done())  # type: ignore[union-attr]
        async with connect(f"{url}/ws/exotel?k=wk") as phone:
            for m in EXOTEL_HANDSHAKE:
                await phone.send(json.dumps(m))
            listener = asyncio.ensure_future(hold_the_line(phone))
            await until(lambda: ears and rt.pipeline_rt is not None and rt.greeting.pipeline_at)
            prt = rt.pipeline_rt
            await ears[0].push_frame(TranscriptionFrame("Hello?", "", "", finalized=True))
            await until(lambda: rt.greeting._answered == "Hello?")
            await until(lambda: prt.gate.open)
            assert asked == [] and prt.turn.awaiting_reply_since is None  # nor does anything wait for one
            await ears[0].push_frame(TranscriptionFrame("Yes, speaking.", "", "", finalized=True))
            await until(lambda: asked)
            await until(lambda: prt.turn.awaiting_reply_since is not None)
            listener.cancel()
        await until(lambda: call.pipeline_done)  # type: ignore[union-attr]
    assert asked == [["Hello?", "Yes, speaking."]]


async def test_a_hello_as_the_line_opens_is_heard_out(settings: Settings, monkeypatch: pytest.MonkeyPatch, mute_services: None) -> None:
    from pipecat.audio.vad.silero import SileroVADAnalyzer

    async def hello(phone: Any) -> None:
        for n in count():  # 0.6 s, the first half of it there before the pipeline runs, and then silence
            payload = base64.b64encode(LOUD if n < 30 else SILENT).decode()
            await phone.send(json.dumps({"event": "media", "media": {"payload": payload}}))
            await asyncio.sleep(0 if n < 15 else 0.02)

    monkeypatch.setattr(SileroVADAnalyzer, "voice_confidence", lambda _vad, audio: float(any(audio)))
    s = replace(settings, ws_key="wk", greeting_delay_s=0.6)
    ctl = FakeController()
    svc = service(s, Provider(), ctl)
    async with asyncio.timeout(60), serving(s, svc) as url:
        await svc.place("call-1", CALLER, s.exotel_caller_id, "hi")
        call, rt = svc.registry.get("call-1"), svc.runtimes["call-1"]
        await until(lambda: rt.greeting._voice.done() and rt.greeting._loading.done())  # type: ignore[union-attr]
        async with connect(f"{url}/ws/exotel?k=wk") as phone:
            for m in EXOTEL_HANDSHAKE:
                await phone.send(json.dumps(m))
            caller = asyncio.ensure_future(hello(phone))
            await next_audio(phone)
            await until(lambda: rt.greeting.cue.hello_ended_at is not None)
            caller.cancel()
        await until(lambda: call.pipeline_done)  # type: ignore[union-attr]
        await svc.on_status("call-1", COMPLETED)
    assert ctl.events[-1][2]["metrics"]["helloReplyMs"] >= 780  # 0.48 s of quiet, and the pause
