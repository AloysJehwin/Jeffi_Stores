"""Calls that open with the greeting, made while they rang or spoken live, the last ones over a local socket with the real
pipeline and turn models. The providers are faked."""

from __future__ import annotations

import asyncio
import base64
import json
import random
import socket
from collections.abc import AsyncIterator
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
from test_greeting import GREETING, PCM, SARVAM_ROW, SOON, Provider, prepare, until, wav
from test_inbound import CALLER, InboundController
from test_routing import EXOTEL_HANDSHAKE
from test_speech import AZ, AZURE, cfg_for
from websockets.asyncio.client import connect

from voice_service import greeting
from voice_service import pipeline as pl
from voice_service.app import create_app
from voice_service.config import Settings
from voice_service.controller import ToolResult
from voice_service.greeting import ReadyAudio
from voice_service.provider_config import merge
from voice_service.service import CallService

turn_models = pl.turn_models  # the real one: no_models replaces it while a test runs

LOUD, SILENT = (b"\x40\x1f" * 10 + b"\xc0\xe0" * 10) * 8, bytes(320)  # 20 ms on the line
VOICE = random.Random(1).randbytes(320)  # the caller's: LOUD is one tone, a voicemail's beep
ASKS = "Good morning! Is this Kumar Stores?"
REPLY = LOUD * 20  # what a line sounds like that Talk.lines doesn't have


@pytest.fixture(autouse=True)
def no_models(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pl, "turn_models", lambda _s: ("vad", "smart-turn"))


@pytest.fixture
def made_for_real(monkeypatch: pytest.MonkeyPatch) -> None:
    """The call service prepares greetings again (conftest.py turns that off)."""
    monkeypatch.setattr(greeting, "prepare", prepare)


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


async def test_the_audio_and_the_models_are_there_before_the_line_opens(settings: Settings, made_for_real: None) -> None:
    svc = service(settings, Provider(), FakeController())
    await svc.place("call-1", CALLER, settings.exotel_caller_id, "hi")
    call, g = svc.registry.get("call-1"), svc.runtimes["call-1"].greeting
    await until(lambda: g._voice.done() and g._loading.done())  # type: ignore[union-attr]
    assert call is not None and call.stream_started_at is None
    assert await g.take_audio("sarvam", 0) == ReadyAudio(GREETING, "sarvam", PCM)
    assert g.models == {"pipeline": ("vad", "smart-turn")}


async def test_an_incoming_call_has_only_its_models_made_ahead(settings: Settings, made_for_real: None) -> None:
    provider = Provider()
    svc = service(settings, provider, InboundController())
    call = (await svc.accept_inbound("exotel", "EX-1", CALLER, settings.exotel_caller_id)).call
    assert call is not None
    g = svc.runtimes[call.call_id].greeting
    await until(lambda: g._loading.done())  # type: ignore[union-attr]
    assert g.models == {"pipeline": ("vad", "smart-turn")}
    assert await g.take_audio("sarvam", 0) is None and await g.take_live() == (None, None)
    assert provider.asked == [] and call.usage == {}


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
    assert ctl.types("call-1") == ["ringing", "busy"] and ctl.events[-1][2]["usage"] == {"tts": SARVAM_ROW}  # it was asked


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


class Talk:
    """The speech services and the model of a whole call. `lines` has the audio of what the voice says and how it ends: None (as
    it should), an event to wait for after the first 80 ms, "goes quiet" or "fails". `asked`: the last words of the context
    each time the model is asked; it says that it is Priya."""

    def __init__(self) -> None:
        self.ears: list[Any] = []
        self.lines: dict[str, tuple[bytes, Any]] = {}
        self.asked: list[str] = []

    async def said(self, words: str) -> None:
        from pipecat.frames.frames import TranscriptionFrame

        await self.ears[0].push_frame(TranscriptionFrame(words, "", "", finalized=True))


@pytest.fixture
def talk(monkeypatch: pytest.MonkeyPatch, mute_services: None) -> Talk:
    from pipecat.frames.frames import (
        ErrorFrame,
        LLMFullResponseEndFrame,
        LLMFullResponseStartFrame,
        LLMTextFrame,
        TTSAudioRawFrame,
    )
    from pipecat.services.anthropic.llm import AnthropicLLMService
    from pipecat.services.sarvam.stt import SarvamSTTService
    from pipecat.services.sarvam.tts import SarvamTTSService

    t = Talk()

    async def listen(stt: Any) -> None:
        t.ears.append(stt)
        await asyncio.Event().wait()

    async def connected(_tts: Any) -> None:
        return None

    async def say(tts: Any, text: str, context_id: str) -> AsyncIterator[Any]:
        pcm, end = t.lines.get(text.strip(), (REPLY, None))

        async def play(part: bytes) -> None:
            if part:
                await tts.append_to_audio_context(context_id, TTSAudioRawFrame(part, 8000, 1, context_id=context_id))

        if isinstance(end, str):
            tts._stop_frame_timeout_s = 0.5  # of quiet, and Pipecat gives the line up (3 s)
            await play(pcm)
            yield ErrorFrame(error="connection reset") if end == "fails" else None
            return
        if end is not None:
            await play(pcm[:1280])
            await end.wait()
            pcm = pcm[1280:]
        yield TTSAudioRawFrame(pcm, 8000, 1, context_id=context_id)  # audio from here, and Pipecat ends the line behind it

    async def answer(llm: Any, context: Any) -> None:
        t.asked.append(context.messages[-1]["content"])
        for f in (LLMFullResponseStartFrame(), LLMTextFrame("This is Priya."), LLMFullResponseEndFrame()):
            await llm.push_frame(f)

    monkeypatch.setattr(SarvamSTTService, "_connect", listen)
    monkeypatch.setattr(SarvamTTSService, "_connect", connected)
    monkeypatch.setattr(SarvamTTSService, "run_tts", say)
    monkeypatch.setattr(AnthropicLLMService, "_process_context", answer)
    return t


class Phone:
    """The other end of the line: what is heard there, until somebody hangs up."""

    def __init__(self, line: Any) -> None:
        self.heard = bytearray()
        self.hung_up = asyncio.ensure_future(self._listen(line))

    async def _listen(self, line: Any) -> None:
        async for message in line:
            m = json.loads(message)
            if m["event"] == "media":
                self.heard += base64.b64decode(m["media"]["payload"])


@asynccontextmanager
async def on_the_line(settings: Settings, svc: CallService, talk: Talk) -> AsyncIterator[tuple[Any, Phone]]:
    """A whole call, picked up when all that is made ahead is there: its pipeline.CallRuntime and the phone. It has been
    reported when this ends."""
    async with asyncio.timeout(60), serving(settings, svc) as url:
        await svc.place("call-1", CALLER, settings.exotel_caller_id, "hi")
        call, rt = svc.registry.get("call-1"), svc.runtimes["call-1"]
        await until(lambda: rt.greeting._voice.done() and rt.greeting._loading.done())  # type: ignore[union-attr]
        async with connect(f"{url}/ws/exotel?k=wk") as line:
            for m in EXOTEL_HANDSHAKE:
                await line.send(json.dumps(m))
            phone = Phone(line)
            await until(lambda: talk.ears and rt.pipeline_rt is not None and rt.greeting.pipeline_at)
            yield rt.pipeline_rt, phone
        await until(lambda: call.pipeline_done)  # type: ignore[union-attr]
        await svc.on_status("call-1", COMPLETED)


async def said_before_it(prt: Any, talk: Talk, words: str) -> None:
    """They speak before the greeting's turn has come (`greeting_delay_s` is long), and the reply waits; then it comes."""
    await talk.said(words)
    await until(lambda: prt.llm.previous._held is not None)
    prt.greeting.cue.delay_s = 0.0
    prt.greeting._changed.set()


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
            payload = base64.b64encode(VOICE if n < 30 else SILENT).decode()
            await phone.send(json.dumps({"event": "media", "media": {"payload": payload}}))
            await asyncio.sleep(0 if n < 15 else 0.02)

    monkeypatch.setattr(SileroVADAnalyzer, "voice_confidence", lambda _vad, audio: float(any(audio)))
    s = replace(settings, ws_key="wk", greeting_delay_s=0.6, greeting_max_wait_s=10.0)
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
            await until(lambda: rt.greeting.started_at and rt.greeting.cue.hello_ended_at is not None)
            caller.cancel()
        await until(lambda: call.pipeline_done)  # type: ignore[union-attr]
        await svc.on_status("call-1", COMPLETED)
    assert ctl.events[-1][2]["metrics"]["helloReplyMs"] >= 780  # 0.48 s of quiet, and the pause


async def test_dont_call_me_again_before_the_greeting_opts_them_out(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk
) -> None:
    from pipecat.services.anthropic.llm import AnthropicLLMService

    class OptsOut(FakeController):
        async def call_tool(self, *args: Any, **kw: Any) -> ToolResult:
            await super().call_tool(*args, **kw)
            return ToolResult(ok=True, say="We won't call you again. Goodbye.", end=True)

    asked: list[tuple[str, bool]] = []

    async def opt_out(_llm: Any, context: Any) -> None:
        prt = svc.runtimes["call-1"].pipeline_rt
        asked.append((context.messages[-1]["content"], prt.greeting.started_at is not None))
        await prt.dispatcher.dispatch("optOut", {}, "t1")

    monkeypatch.setattr(AnthropicLLMService, "_process_context", opt_out)
    s = replace(settings, ws_key="wk", greeting_delay_s=60.0)
    ctl = OptsOut(make_session(greeting=ASKS))
    svc = service(s, Provider(), ctl)
    async with on_the_line(s, svc, talk) as (prt, phone):
        await said_before_it(prt, talk, "Don't call me again.")
        await phone.hung_up
    assert asked == [("Don't call me again.", True)] and ctl.tool_calls == [("call-1", "optOut", {})]
    assert phone.heard.count(PCM) == 1 and phone.heard.index(PCM) < phone.heard.index(REPLY)  # the greeting, then the goodbye
    assert (ctl.events[-1][2]["hangupBy"], ctl.events[-1][2]["endReason"]) == ("agent", "tool_end")


@pytest.mark.parametrize("words", ["I can't hear you.", None], ids=["they speak", "they wait"])
async def test_nothing_is_recorded_after_a_greeting_that_broke_off(settings: Settings, talk: Talk, words: str | None) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    svc = service(s, Provider(httpx.Response(500)), FakeController(make_session(greeting=ASKS)))
    talk.lines[ASKS] = (PCM[:1280], "goes quiet")
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: PCM[:1280] in phone.heard)
        if words:
            await talk.said(words)
        await until(lambda: REPLY in phone.heard and not prt.turn.bot_speaking)
        assert prt.greeting.broken and not prt.gate.open
    assert talk.asked == [words or pl.BROKEN_NOTE]  # who is calling, unless they get a reply anyway


async def test_a_line_that_fails_behind_the_greeting_does_not_stop_the_recording(settings: Settings, talk: Talk) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = FakeController(make_session(greeting=ASKS))
    svc = service(s, Provider(httpx.Response(500)), ctl)
    talk.lines = {ASKS: (PCM * 4, None), "One moment.": (b"", "fails")}
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: prt.greeting.started_at)
        await prt.speak("One moment.", direct=True)  # it fails while the greeting still plays
        await until(lambda: prt.gate.open)
        await prt.speak("Are you there?", direct=True)
        await until(lambda: REPLY in phone.heard and not prt.turn.bot_speaking)
        assert prt.gate.open and not prt.greeting.broken and not prt.introduce
    assert "tts_error" in [i["kind"] for _, type_, data in ctl.events if type_ == "activity" for i in data["items"]]
    assert talk.asked == []


async def test_a_greeting_goes_on_after_a_pause_they_spoke_in(settings: Settings, talk: Talk) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    svc = service(s, Provider(httpx.Response(500)), FakeController(make_session(greeting=ASKS)))
    rest = asyncio.Event()
    talk.lines[ASKS] = (PCM, rest)
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: PCM[:1280] in phone.heard)
        await talk.said("I can't hear you.")
        await until(lambda: prt.last_bot_stop)  # to Pipecat it has stopped speaking
        assert prt.greeting.finished_at is None and not prt.gate.open
        rest.set()
        await until(lambda: prt.gate.open and PCM in phone.heard)
        assert not prt.greeting.broken and not prt.introduce


async def test_a_reply_that_waits_for_a_greeting_without_sound_is_not_said(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk
) -> None:
    monkeypatch.setattr(greeting, "START_S", 1.5)
    s = replace(settings, ws_key="wk", greeting_delay_s=60.0)
    ctl = FakeController(make_session(greeting=ASKS))
    svc = service(s, Provider(httpx.Response(500)), ctl)
    talk.lines[ASKS] = (b"", "goes quiet")
    async with on_the_line(s, svc, talk) as (prt, phone):
        await said_before_it(prt, talk, "Don't call me again.")
        await phone.hung_up
        assert not prt.gate.open
    assert talk.asked == [] and not phone.heard
    assert ctl.types("call-1")[-1] == "error" and ctl.events[-1][2]["reason"] == "tts_error"
