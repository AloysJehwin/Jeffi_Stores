"""Whole calls over a local socket, with the real pipeline and turn models: how they open, and how they end. The speech
services and the model are faked."""

from __future__ import annotations

import asyncio
import base64
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from typing import Any

import httpx
import pytest
from conftest import FakeController, make_session
from pipecat.services.sarvam.tts import SarvamTTSService
from test_greeting import PCM, Provider, until
from test_greeting_call import (  # noqa: F401  (three of them fixtures)
    COMPLETED,
    SILENT,
    VOICE,
    made_for_real,
    mute_services,
    no_models,
    service,
    serving,
)
from test_inbound import CALLER
from test_routing import EXOTEL_HANDSHAKE
from websockets.asyncio.client import connect

from voice_service import greeting
from voice_service import pipeline as pl
from voice_service.config import Settings
from voice_service.controller import ToolResult
from voice_service.service import CallService

ASKS = "Good morning! Is this Kumar Stores?"
GOODBYE = "We won't call you again. Goodbye."
REPLY = (b"\x40\x1f" * 10 + b"\xc0\xe0" * 10) * 160  # what a line sounds like that Talk.lines doesn't have
RUN_TTS = SarvamTTSService.run_tts  # Pipecat's own; `talk` has another


class Talk:
    """The speech services and the model of a whole call. `lines` has the audio of what the voice says and how it goes: None (as
    it should), an event to wait for after the first 80 ms, "comes late", "goes quiet" or "fails". `asked`: the last words of the
    context each time the model is asked; it says that it is Priya."""

    def __init__(self) -> None:
        self.ears: list[Any] = []
        self.lines: dict[str, tuple[bytes, Any]] = {}
        self.asked: list[str] = []

    async def said(self, words: str) -> None:
        from pipecat.frames.frames import TranscriptionFrame

        await self.ears[0].push_frame(TranscriptionFrame(words, "", "", finalized=True))


@pytest.fixture
def talk(monkeypatch: pytest.MonkeyPatch, mute_services: None) -> Talk:
    from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
    from pipecat.audio.vad.silero import SileroVADAnalyzer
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
            if end == "comes late":  # Pipecat takes the line up again for it, as for Azure's
                await asyncio.sleep(1)
                yield TTSAudioRawFrame(pcm, 8000, 1, context_id=context_id)
                return
            await play(pcm)
            if end == "goes quiet":
                tts._asked.append(context_id)  # with the end of the sentence still to come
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
    monkeypatch.setattr(SileroVADAnalyzer, "voice_confidence", lambda _vad, audio: float(any(audio)))
    # Their voice here is noise, which the model finds finished or not by its length: a slow machine got the other answer.
    monkeypatch.setattr(LocalSmartTurnAnalyzerV3, "_predict_endpoint", lambda _turn, _audio: {"prediction": 1, "probability": 1.0})
    return t


class Ends(FakeController):
    """Every tool says goodbye and ends the call."""

    async def call_tool(self, *args: Any, **kw: Any) -> ToolResult:
        await super().call_tool(*args, **kw)
        return ToolResult(ok=True, say=GOODBYE, end=True)


class Phone:
    """The other end of the line: what is heard there, until somebody hangs up."""

    def __init__(self, line: Any) -> None:
        self.line = line
        self.heard = bytearray()
        self.events: list[str] = []
        self.hung_up = asyncio.ensure_future(self._listen(line))

    async def _listen(self, line: Any) -> None:
        async for message in line:
            m = json.loads(message)
            self.events.append(m["event"])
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


async def on_their_side(prt: Any, phone: Phone, speaking: bool) -> None:
    """A voice until the call notices it, or silence until it notices that."""
    payload = base64.b64encode(VOICE if speaking else SILENT).decode()
    while prt.watch.speaking is not speaking:
        await phone.line.send(json.dumps({"event": "media", "media": {"payload": payload}}))
        await asyncio.sleep(0.02)


class Sarvam:
    """Its end of the voice's socket: it keeps what it is sent until a flush, then makes that and says `final`."""

    def __init__(self) -> None:
        from websockets.protocol import State

        self.state = State.OPEN
        self.kept, self.made = "", asyncio.Queue[str]()

    async def send(self, message: str) -> None:
        m = json.loads(message)
        if m["type"] == "text":
            self.kept += m["data"]["text"]
        elif m["type"] == "flush":
            pcm = sound_of(self.kept)
            self.kept = ""
            self.made.put_nowait(json.dumps({"type": "audio", "data": {"audio": base64.b64encode(pcm).decode()}}))
            self.made.put_nowait(json.dumps({"type": "event", "data": {"event_type": "final"}}))

    async def __aiter__(self) -> AsyncIterator[str]:
        while True:
            yield await self.made.get()

    async def close(self) -> None:
        pass


def sound_of(sentence: str) -> bytes:
    return bytes([len(sentence.strip()), 0x1F]) * 1600  # 0.2 s


@pytest.fixture
def sarvam(talk: Talk, monkeypatch: pytest.MonkeyPatch) -> None:
    async def connect_voice(tts: Any) -> None:
        tts._websocket = Sarvam()
        tts._receive_task = tts.create_task(tts._receive_task_handler(tts._report_error))

    monkeypatch.setattr(SarvamTTSService, "run_tts", RUN_TTS)
    monkeypatch.setattr(SarvamTTSService, "_connect", connect_voice)


async def test_the_first_sentence_is_heard_while_the_model_writes_the_second(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk, sarvam: None
) -> None:
    from pipecat.frames.frames import LLMFullResponseEndFrame, LLMFullResponseStartFrame, LLMTextFrame
    from pipecat.services.anthropic.llm import AnthropicLLMService

    heard_it = asyncio.Event()

    async def answer(llm: Any, _context: Any) -> None:
        for f in (LLMFullResponseStartFrame(), LLMTextFrame("Super! "), LLMTextFrame("Where is")):
            await llm.push_frame(f)
        await heard_it.wait()
        for f in (LLMTextFrame(" your shop?"), LLMFullResponseEndFrame()):
            await llm.push_frame(f)

    monkeypatch.setattr(AnthropicLLMService, "_process_context", answer)
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = FakeController(make_session(greeting=ASKS))
    async with on_the_line(s, service(s, Provider(), ctl), talk) as (prt, phone):
        await until(lambda: prt.gate.open)
        await talk.said("Yes, tell me.")
        await until(lambda: sound_of("Super!") in phone.heard)
        assert sound_of("Where is your shop?") not in phone.heard and prt.turn.bot_speaking
        heard_it.set()
        await until(lambda: sound_of("Where is your shop?") in phone.heard and not prt.turn.bot_speaking)
    assert [t["text"] for t in ctl.events[-1][2]["transcript"]] == [ASKS, "Yes, tell me.", "Super! Where is your shop?"]


async def test_a_save_beside_the_words_brings_no_second_reply(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk, sarvam: None
) -> None:
    from pipecat.frames.frames import LLMFullResponseEndFrame, LLMFullResponseStartFrame, LLMTextFrame
    from pipecat.services.anthropic.llm import AnthropicLLMService
    from pipecat.services.llm_service import FunctionCallFromLLM

    saved = asyncio.Event()
    notes: list[str] = []

    class SavesSlowly(FakeController):
        async def call_tool(self, *args: Any, **kw: Any) -> ToolResult:
            await saved.wait()
            await super().call_tool(*args, **kw)
            return ToolResult(ok=True, data={"stillMissing": ["hours"]})

    async def answer(llm: Any, context: Any) -> None:
        talk.asked.append(context.messages[-1]["content"])
        notes[:] = [m["content"] for m in context.messages if m["role"] == "developer"]
        await llm.push_frame(LLMFullResponseStartFrame())
        await llm.push_frame(LLMTextFrame("Super! Where is your shop?"))
        if len(talk.asked) == 1:
            await llm.run_function_calls([FunctionCallFromLLM(context=context, tool_call_id="t1", function_name="addDetails", arguments={})])
        await llm.push_frame(LLMFullResponseEndFrame())

    monkeypatch.setattr(AnthropicLLMService, "_process_context", answer)
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = SavesSlowly(make_session(greeting=ASKS, tools=[{"name": "addDetails", "quiet": True, "input_schema": {"type": "object", "properties": {}}}]))
    async with on_the_line(s, service(s, Provider(), ctl), talk) as (prt, phone):
        await until(lambda: prt.gate.open)
        await talk.said("We make sweets.")
        await until(lambda: sound_of("Where is your shop?") in phone.heard and not prt.turn.bot_speaking)
        assert ctl.tool_calls == []  # it is still being saved
        saved.set()
        await until(lambda: ctl.tool_calls)
        await asyncio.sleep(0.3)
        assert talk.asked == ["We make sweets."]
        await talk.said("In Madurai.")
        await until(lambda: len(talk.asked) == 2)
    assert talk.asked[1] == "In Madurai." and "stillMissing" in notes[-1]  # what came of the save, with their next words


async def test_the_words_they_hang_up_on_are_in_the_transcript(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk
) -> None:
    from pipecat.services.sarvam.stt import SarvamSTTService

    class Ears:
        """Sarvam's end: it writes out what it heard once the sentence is over."""

        async def transcribe(self, **_kw: Any) -> None:
            pass

        async def flush(self) -> None:
            await asyncio.sleep(0.2)
            await talk.said("Don't call me")
            await asyncio.sleep(0.1)
            await talk.said("again.")

    async def listen(stt: Any) -> None:
        talk.ears.append(stt)
        stt._socket_client = Ears()

    monkeypatch.setattr(SarvamSTTService, "_connect", listen)
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = FakeController(make_session(greeting=ASKS))
    svc = service(s, Provider(), ctl)
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: prt.gate.open)
        await on_their_side(prt, phone, speaking=True)
        assert prt.transcript.said("user") == ""  # and in the middle of it the line closes
    data = ctl.events[-1][2]
    assert [t["text"] for t in data["transcript"]] == [ASKS, "Don't call me", "again."]
    assert (data["hangupBy"], data["endReason"]) == ("caller", "remote_hangup")


async def test_a_reply_they_hang_up_before_is_not_in_the_transcript(settings: Settings, talk: Talk) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = FakeController(make_session(greeting=ASKS))
    svc = service(s, Provider(), ctl)
    talk.lines["This is Priya."] = (b"", "goes quiet")
    async with on_the_line(s, svc, talk) as (prt, _phone):
        await until(lambda: prt.gate.open)
        await talk.said("Don't call me again.")
        await until(lambda: prt.bot_text)
    assert [t["text"] for t in ctl.events[-1][2]["transcript"]] == [ASKS, "Don't call me again."]


async def test_words_over_the_goodbye_are_answered_before_the_call_ends(settings: Settings, talk: Talk) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = Ends(make_session(greeting=ASKS))
    svc = service(s, Provider(), ctl)
    talk.lines[GOODBYE] = (PCM * 15, None)
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: prt.gate.open)
        await prt.dispatcher.dispatch("endCall", {}, "t1")
        await until(lambda: prt.end.spoke)
        await on_their_side(prt, phone, speaking=True)
        await on_their_side(prt, phone, speaking=False)
        await talk.said("One more question.")
        await until(lambda: REPLY in phone.heard and not prt.turn.bot_speaking)
        assert prt.end is None and talk.asked == ["One more question."]
        talk.lines[GOODBYE] = (PCM, None)
        await prt.dispatcher.dispatch("endCall", {}, "t2")
        await phone.hung_up
    data = ctl.events[-1][2]
    assert [t["text"] for t in data["transcript"]] == [ASKS, GOODBYE, "One more question.", "This is Priya.", GOODBYE]
    assert (data["hangupBy"], data["endReason"]) == ("agent", "tool_end")


async def test_an_ok_bye_over_the_goodbye_ends_the_call(settings: Settings, talk: Talk) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    ctl = Ends(make_session(greeting=ASKS))
    svc = service(s, Provider(), ctl)
    talk.lines[GOODBYE] = (PCM * 15, None)
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: prt.gate.open)
        await prt.dispatcher.dispatch("endCall", {}, "t1")
        await until(lambda: prt.end.spoke)
        await on_their_side(prt, phone, speaking=True)
        await on_their_side(prt, phone, speaking=False)
        await talk.said("Okay, thank you, bye.")
        await phone.hung_up
    data = ctl.events[-1][2]
    assert [t["text"] for t in data["transcript"]][:3] == [ASKS, GOODBYE, "Okay, thank you, bye."] and prt.went_on == 0
    assert (data["hangupBy"], data["endReason"]) == ("agent", "tool_end")


async def test_dont_call_me_again_before_the_greeting_opts_them_out(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk
) -> None:
    from pipecat.services.anthropic.llm import AnthropicLLMService

    asked: list[tuple[str, bool]] = []

    async def opt_out(_llm: Any, context: Any) -> None:
        prt = svc.runtimes["call-1"].pipeline_rt
        asked.append((context.messages[-1]["content"], prt.greeting.started_at is not None))
        await prt.dispatcher.dispatch("optOut", {}, "t1")

    monkeypatch.setattr(AnthropicLLMService, "_process_context", opt_out)
    s = replace(settings, ws_key="wk", greeting_delay_s=60.0)
    ctl = Ends(make_session(greeting=ASKS))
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


async def test_a_greeting_whose_voice_comes_late_is_heard_out_and_recorded_from(settings: Settings, talk: Talk) -> None:
    s = replace(settings, ws_key="wk", greeting_delay_s=0.05)
    svc = service(s, Provider(httpx.Response(500)), FakeController(make_session(greeting=ASKS)))
    talk.lines[ASKS] = (PCM, "comes late")
    async with on_the_line(s, svc, talk) as (prt, phone):
        await until(lambda: prt.gate.open)
        assert PCM in phone.heard and not prt.greeting.broken and not prt.introduce
    assert talk.asked == []  # they know who is calling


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
