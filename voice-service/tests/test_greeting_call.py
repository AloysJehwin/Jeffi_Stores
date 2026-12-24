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
from voice_service.greeting import ReadyAudio
from voice_service.provider_config import merge
from voice_service.service import CallService

turn_models = pl.turn_models  # the real one: no_models replaces it while a test runs

SILENT, VOICE = bytes(320), random.Random(1).randbytes(320)  # 20 ms on the line; not one tone, as a voicemail's beep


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
