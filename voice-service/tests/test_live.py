"""Gemini Live through the AI gateway: the client against a fake gateway socket in-process, the call bridge with its
frames captured. No network beyond 127.0.0.1, no keys."""

import asyncio
import json
import time
from collections.abc import Callable
from dataclasses import replace
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import numpy as np
import pytest
from conftest import FakeController, make_session
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    TTSAudioRawFrame,
    TTSSpeakFrame,
    TTSStartedFrame,
    TTSStoppedFrame,
)
from pipecat.serializers.exotel import ExotelFrameSerializer
from test_greeting import Provider, prepare, until
from test_greeting_call import COMPLETED, next_audio, service, serving
from test_inbound import CALLER
from test_pipeline import seen
from test_routing import EXOTEL_HANDSHAKE
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

from voice_service import gateway_live as gl
from voice_service import greeting
from voice_service import live_engine as le
from voice_service import phrases
from voice_service import pipeline as pl
from voice_service.calls import Call, Outcome, usage_report
from voice_service.config import Settings, load_settings
from voice_service.controller import ToolResult
from voice_service.conversation import Action, TurnState
from voice_service.provider_config import merge
from voice_service.tools import NOTED_RESULT, TURN_LIMIT_RESULT
from voice_service.voicemail import VoicemailDetector

USAGE = {
    "provider": "google",
    "model": "gemini-live-1",
    "tokens": {"textIn": 10, "audioIn": 500, "cachedIn": 0, "textOut": 5, "audioOut": 900, "thoughts": 0},
    "audioSeconds": {"in": 12.5, "out": 9.0},
    "units": [{"capability": "audio", "type": "input_audio_tokens", "qty": 500}],
    "costInr": 1.25,
}
READY = {"type": "ready", "sessionId": "ls-1", "provider": "google", "model": "gemini-live-1", "inputRate": 16000,
         "outputRate": 24000, "maxSeconds": 960, "idleSeconds": 60}
LIVE = {"kind": "gemini_live"}


def tone(rate: int, seconds: float) -> bytes:
    t = np.arange(int(rate * seconds)) / rate
    return (np.sin(2 * np.pi * 440 * t) * 8000).astype(np.int16).tobytes()


class FakeGateway:
    """The gateway's /v1/ws/live: refuses the handshake, or answers `ready`, runs `script`, then records what comes."""

    def __init__(self, refuse: tuple[int, str] | None = None, script: Any = None) -> None:
        self.refuse, self.script = refuse, script
        self.requests: list[tuple[str, str | None]] = []
        self.json: list[dict[str, Any]] = []
        self.audio: list[bytes] = []
        self.url = ""

    async def __aenter__(self) -> "FakeGateway":
        self.server = await serve(self.handler, "127.0.0.1", 0, process_request=self.process_request)
        self.url = f"http://127.0.0.1:{self.server.sockets[0].getsockname()[1]}"
        return self

    async def __aexit__(self, *_: Any) -> None:
        self.server.close()
        await self.server.wait_closed()

    def process_request(self, connection: Any, request: Any) -> Any:
        self.requests.append((request.path, request.headers.get("Authorization")))
        return connection.respond(*self.refuse) if self.refuse else None

    async def handler(self, ws: Any) -> None:
        self.json.append(json.loads(await ws.recv()))
        await ws.send(json.dumps(READY))
        if self.script:
            await self.script(ws, self)
            if ws.close_code is not None:
                return
        async for m in ws:
            if isinstance(m, bytes):
                self.audio.append(m)
                continue
            msg = json.loads(m)
            self.json.append(msg)
            if msg.get("type") == "close":
                await ws.send(json.dumps({"type": "closed", "code": 1000, "reason": "normal", "usage": USAGE}))
                await ws.close(1000, "normal")
                return


class FakeClient:
    """Stands in for LiveClient in bridge tests: records what would go up."""

    def __init__(self) -> None:
        self.texts: list[str] = []
        self.results: list[tuple[str, str, Any, str | None]] = []
        self.sent: list[bytes] = []
        self.close_code: int | None = None
        self.final_usage: dict[str, Any] | None = None

    async def text(self, text: str) -> None:
        self.texts.append(text)

    async def tool_result(self, cid: str, name: str, result: Any, scheduling: str | None = None) -> None:
        self.results.append((cid, name, result, scheduling))

    async def send_audio(self, pcm: bytes) -> None:
        self.sent.append(pcm)

    async def close(self) -> None:
        pass

    async def abort(self) -> None:
        pass


class FakeTTS:
    def __init__(self) -> None:
        self.frames: list[Any] = []

    async def queue_frame(self, frame: Any) -> None:
        self.frames.append(frame)


class Out:
    """What the bridge pushed down the pipeline, and how often it interrupted."""

    def __init__(self) -> None:
        self.frames: list[Any] = []
        self.interruptions = 0


class ToolController(FakeController):
    def __init__(self, result: ToolResult) -> None:
        super().__init__()
        self.result = result

    async def call_tool(self, call_id: str, tool: str, args: dict[str, Any], timeout_s: float = 20, **_: Any) -> ToolResult:
        self.tool_calls.append((call_id, tool, args))
        return self.result


def runtime(settings: Settings, controller: Any = None, **session: Any) -> pl.CallRuntime:
    async def post_event(_type: str, _data: dict[str, Any]) -> None:
        pass

    return pl.CallRuntime(
        call=Call(call_id="c1", to="+91", from_="", language="hi", provider="exotel"),
        session=make_session(**session),
        cfg=merge(None, settings),
        deps=pl.CallDeps(controller=controller or FakeController(), settings=settings, uploader=None, post_event=post_event),
        turn=TurnState(silence_s=14),
        voicemail=VoicemailDetector(window_s=8),
    )


def bridge(rt: pl.CallRuntime, client: Any = None, ready: gl.LiveReady | None = None) -> tuple[le.LiveBridge, Out, Any]:
    client = client or FakeClient()
    b = le.LiveBridge(rt, client, ready or gl.LiveReady("ls-1", "google", "gemini-live-1", 16000, 24000, 960, 60))
    out = Out()

    async def push(frame: Any, _direction: Any = None) -> None:
        out.frames.append(frame)

    async def interrupt() -> None:
        out.interruptions += 1

    b.push_frame = push  # type: ignore[method-assign]
    b.broadcast_interruption = interrupt  # type: ignore[method-assign]
    rt.live = b
    rt.dispatcher = pl.build_dispatcher(rt, le._no_say, le._no_filler)
    return b, out, client


async def tool_call(b: le.LiveBridge, name: str, args: dict[str, Any] | None = None, cid: str = "t1") -> None:
    await b.on_event({"type": "tool_call", "calls": [{"id": cid, "name": name, "args": args or {}}]})
    await asyncio.gather(*list(b.tools.values()))


# ── the client ──


def test_the_live_url_is_a_socket_url_without_the_token() -> None:
    assert gl.live_url("https://gw.test/", "google", "gemini-live-1") == (
        "wss://gw.test/v1/ws/live?provider=google&model=gemini-live-1&namespace=platform"
    )
    assert gl.live_url("http://localhost:8080", "google", "m").startswith("ws://localhost:8080/v1/ws/live?")


@pytest.mark.parametrize(
    ("code", "reason"),
    [(1000, "normal"), (1001, "gateway_shutdown"), (4402, "budget_exhausted"), (4408, "timeout"), (4409, "provider_inactive"),
     (4429, "upstream_rate_limited"), (4502, "upstream_error"), (4503, "slow_consumer"), (4504, "session_time_limit"),
     (1006, "connection_lost"), (None, "connection_lost"), (4999, "upstream_error")],
)
def test_close_codes_name_what_happened(code: int | None, reason: str) -> None:
    assert gl.close_reason(code) == reason


@pytest.mark.parametrize(
    ("status", "body", "code"),
    [
        (409, json.dumps({"error": "provider is switched off", "code": "provider_inactive"}), "provider_inactive"),
        (503, json.dumps({"error": "too many sessions", "code": "session_limit"}), "session_limit"),
        (401, "nope", "unauthorized"),
    ],
)
async def test_a_refused_handshake_names_the_gateways_code(status: int, body: str, code: str) -> None:
    async with FakeGateway(refuse=(status, body)) as gw:
        client = gl.LiveClient(gl.live_url(gw.url, "google", "gemini-live-1"), "tok-1")
        with pytest.raises(gl.LiveRefused) as e:
            await client.connect({"inputRate": 16000})
    assert e.value.code == code and e.value.status == status
    path, auth = gw.requests[0]
    assert auth == "Bearer tok-1" and "tok-1" not in path
    assert "provider=google" in path and "model=gemini-live-1" in path and "namespace=platform" in path


async def test_start_carries_the_session_and_ready_comes_back(settings: Settings) -> None:
    tools = [
        {"name": "bookDemo", "description": "Book a demo", "input_schema": {"type": "object", "properties": {"day": {"type": "string"}}, "required": ["day"]}},
        {"name": "optOut", "description": "Stop calls", "input_schema": {"type": "object", "properties": {}}},
    ]
    rt = runtime(settings, tools=tools, language="ta")
    async with FakeGateway() as gw:
        client = gl.LiveClient(gl.live_url(gw.url, "google", "gemini-live-1"), "tok")
        ready = await client.connect(le.start_message(settings, rt.session, {"kind": "gemini_live", "voice": "Kore"}))
        await client.close()
    start = gw.json[0]
    assert (ready.session_id, ready.input_rate, ready.output_rate) == ("ls-1", 16000, 24000)
    assert start["type"] == "start" and start["instructions"] == rt.session.systemPrompt
    assert (start["language"], start["inputRate"], start["transcribe"], start["voice"]) == ("ta", 16000, True, "Kore")
    assert start["vad"] == {"silenceMs": 200, "prefixMs": 100, "endSensitivity": "high"}
    assert start["tools"][0]["parameters"]["required"] == ["day"] and "parameters" not in start["tools"][1]
    assert gw.json[-1] == {"type": "close"}


@pytest.mark.parametrize(("code", "want"), [("hi", "hi"), ("ta-IN", "ta"), ("en", "en-IN"), ("en-IN", "en-IN"), ("fr", "en-IN"), ("", "en-IN")])
def test_the_session_language_as_live_takes_it(code: str, want: str) -> None:
    assert le.live_language(code) == want


def test_live_knobs_come_from_env() -> None:
    s = load_settings({"AI_GATEWAY_URL": "https://gw.test/", "AI_GATEWAY_TOKEN": " t ", "VOICE_LIVE_SILENCE_MS": "650",
                       "VOICE_LIVE_START_SENSITIVITY": "LOW", "VOICE_LIVE_END_SENSITIVITY": "loud"})
    assert (s.ai_gateway_url, s.ai_gateway_token, s.live_model, s.live_silence_ms) == ("https://gw.test", "t", "gemini-4-live", 650)
    assert (s.live_start_sensitivity, s.live_end_sensitivity) == ("low", "")


# ── audio ──


async def test_model_audio_comes_down_at_the_line_rate(settings: Settings) -> None:
    rt = runtime(settings)
    b, out, _ = bridge(rt)
    b.greeting = "done"
    one_s = tone(24000, 1.0)
    for i in range(0, len(one_s), 960):  # 20 ms pieces
        await b.on_audio(one_s[i : i + 960])
    await b.on_event({"type": "turn_complete"})
    audio = [f for f in out.frames if isinstance(f, TTSAudioRawFrame)]
    assert all(f.sample_rate == 8000 for f in audio)
    assert abs(sum(len(f.audio) for f in audio) // 2 - 8000) <= 80
    assert isinstance(out.frames[0], TTSStartedFrame) and isinstance(out.frames[-1], TTSStoppedFrame)


async def test_caller_audio_goes_up_at_16k_in_40_ms_messages(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, _ = bridge(rt)
    b.greeting = "done"
    await b.on_input_audio(tone(16000, 0.1), 16000)
    assert b.audio_q.qsize() == 2 and len(b.pcm) == 640
    b2, _, _ = bridge(runtime(settings))
    b2.greeting = "done"
    await b2.on_input_audio(tone(8000, 1.0), 8000)  # the transport's rate is 16 kHz; any other is resampled
    up = b2.audio_q.qsize() * 1280 + len(b2.pcm)
    assert 28800 <= up <= 32640
    assert all(len(c) == 1280 for c in list(b2.audio_q._queue))  # type: ignore[attr-defined]


async def test_the_greeting_plays_in_full_before_the_caller_is_heard(settings: Settings) -> None:
    rt = runtime(settings)
    b, out, client = bridge(rt)
    await b.on_input_audio(tone(16000, 0.2), 16000)
    assert b.audio_q.empty()
    await b.greet(rt.session.greeting)
    assert client.texts == [le.GREETING_PROMPT.format(text=rt.session.greeting)]
    await b.on_audio(tone(24000, 0.2))
    await b.on_event({"type": "interrupted"})
    assert out.interruptions == 0 and all(not f.interruptible for f in out.frames)
    await b.on_event({"type": "turn_complete"})
    assert b.greeting == "said" and isinstance(out.frames[-1], TTSStoppedFrame) and not out.frames[-1].interruptible
    await b.on_input_audio(tone(16000, 0.2), 16000)
    assert b.audio_q.empty()  # said, but still playing
    b.on_bot_stopped(time.monotonic())
    await b.on_input_audio(tone(16000, 0.2), 16000)
    assert b.greeting == "done" and b.audio_q.qsize() == 5  # 200 ms in 40 ms messages


async def being_greeted(settings: Settings) -> tuple[pl.CallRuntime, le.LiveBridge, Out, Any]:
    """A call that is hearing the first of its greeting."""
    rt = runtime(settings)
    b, out, client = bridge(rt)
    rt.gate.queue_notice()
    await b.greet(rt.session.greeting)
    await b.on_audio(tone(24000, 0.2))
    await seen(rt, BotStartedSpeakingFrame())
    return rt, b, out, client


async def quiet(rt: pl.CallRuntime, b: le.LiveBridge, bridge_first: bool = True) -> None:
    """The line has played what it had, or has had nothing for 3 s: the bridge and the call's observer hear of it, in
    either order."""
    if bridge_first:
        b.on_bot_stopped(time.monotonic())
    await seen(rt, BotStoppedSpeakingFrame())
    if not bridge_first:
        b.on_bot_stopped(time.monotonic())


@pytest.mark.parametrize("bridge_first", [True, False])
async def test_the_recording_opens_once_the_model_has_said_all_of_the_greeting(settings: Settings, bridge_first: bool) -> None:
    rt, b, _, client = await being_greeted(settings)
    await pl.tick(rt, time.monotonic())  # all of it is played, but only the model can say so, a moment later
    assert rt.greeting.finished_at is None and not b.listening
    await b.on_event({"type": "turn_complete"})
    assert not rt.gate.open
    await quiet(rt, b, bridge_first)
    await pl.tick(rt, time.monotonic())
    assert rt.gate.open and b.listening
    await pl.tick(rt, time.monotonic() + 1)
    assert len(client.texts) == 1 and rt.end is None  # nobody is introduced


@pytest.mark.parametrize("bridge_first", [True, False])
async def test_a_greeting_the_model_stopped_in_is_not_recorded_and_it_says_who_is_calling(settings: Settings, bridge_first: bool) -> None:
    rt, b, out, client = await being_greeted(settings)
    await quiet(rt, b, bridge_first)
    now = time.monotonic()
    for later in (0, pl.INTRODUCE_AFTER_S + 0.1, 5):
        await pl.tick(rt, now + later)
    assert client.texts[1:] == [pl.BROKEN_NOTE] and rt.end is None
    assert b.listening and not rt.gate.open
    # Its end, after all; then an ordinary line.
    await b.on_event({"type": "turn_complete"})
    out.frames.clear()
    await b.on_audio(tone(24000, 0.2))
    await seen(rt, BotStartedSpeakingFrame())
    await b.on_event({"type": "turn_complete"})
    await quiet(rt, b, bridge_first)
    assert all(f.interruptible for f in out.frames if isinstance(f, TTSAudioRawFrame)) and not rt.gate.open


@pytest.mark.parametrize("live", ["never said it", "was lost in it", "was closed in it"])
async def test_what_follows_a_greeting_live_did_not_finish_opens_no_recording(settings: Settings, live: str) -> None:
    rt = runtime(settings)
    b, _, client = bridge(rt)
    rt.tts = FakeTTS()
    rt.gate.queue_notice()
    await b.greet(rt.session.greeting)
    if live == "never said it":
        await b.tick(b.asked_at + settings.live_greeting_timeout_s + 0.01)
    else:
        await b.on_audio(tone(24000, 0.2))
        await seen(rt, BotStartedSpeakingFrame())
        client.close_code = 4502 if live == "was lost in it" else 1000
        await b.on_closed()
        await seen(rt, BotStoppedSpeakingFrame())
    assert [f.text for f in rt.tts.frames] == ([] if live == "was closed in it" else [phrases.apology("hi")])
    await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame())
    assert rt.end is not None and not rt.gate.open


async def test_no_greeting_from_live_fails_the_call(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, _ = bridge(rt)
    await b.greet("Hello")
    # Just past the timeout: (asked_at + t) - asked_at can round under t when the sum crosses a power of two.
    await b.tick(b.asked_at + settings.live_greeting_timeout_s + 0.01)
    assert rt.call.outcome == Outcome.ERROR and rt.call.error_reason == "live_no_greeting"


async def test_interrupted_drops_the_queued_audio_and_marks_the_turn_cut_off(settings: Settings) -> None:
    rt = runtime(settings)
    b, out, _ = bridge(rt)
    b.greeting = "done"
    rt.gate.open = True
    await b.on_audio(tone(24000, 0.2))
    await b.on_event({"type": "transcript", "role": "assistant", "text": "Our plan"})
    await b.on_event({"type": "transcript", "role": "assistant", "text": " costs"})
    rt.turn.bot_speaking = True
    await b.on_event({"type": "interrupted"})
    assert out.interruptions == 1 and rt.cut_in and not b.responding
    pl.flush_bot_text(rt)
    turn = rt.transcript.turns[-1]
    assert (turn["role"], turn["text"], turn["interrupted"]) == ("agent", "Our plan costs", True)
    out.frames.clear()
    await b.on_audio(tone(24000, 0.05))
    assert isinstance(out.frames[0], TTSStartedFrame)  # the next reply starts afresh


# ── turns, notes, voicemail ──


async def test_user_pieces_make_one_turn_that_owes_a_reply(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, _ = bridge(rt)
    b.greeting = "done"
    await b.on_event({"type": "transcript", "role": "user", "text": "Haan,"})
    await b.on_event({"type": "transcript", "role": "user", "text": " boliye"})
    assert rt.turn.awaiting_reply_since is not None
    await b.on_audio(tone(24000, 0.05))
    assert [t["text"] for t in rt.transcript.turns] == ["Haan, boliye"]


async def test_silence_and_dead_air_go_to_the_model(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, client = bridge(rt)
    await pl.apply_action(rt, Action.CHECK_IN)
    await pl.apply_action(rt, Action.FILLER)
    assert client.texts == [pl.CHECK_IN_NOTE, le.SAY_PROMPT.format(text=phrases.filler("hi", 0, None))]


async def test_a_voicemail_phrase_in_the_callers_words_ends_the_call(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, _ = bridge(rt)
    b.greeting = "done"
    rt.voicemail.start(time.monotonic())
    await b.on_event({"type": "transcript", "role": "user", "text": "Please leave a message after the "})
    assert rt.call.outcome == Outcome.VOICEMAIL and rt.end is not None and rt.end.reason == "voicemail"


# ── tools ──


async def test_a_controller_say_goes_back_for_the_model_to_speak_verbatim_then_the_call_ends(settings: Settings) -> None:
    ctl = ToolController(ToolResult(ok=True, say="Done, I've sent the link on WhatsApp.", end=True))
    rt = runtime(settings, ctl)
    b, _, client = bridge(rt)
    await tool_call(b, "sendLink", {"channel": "whatsapp"})
    cid, name, result, scheduling = client.results[0]
    assert (cid, name, scheduling) == ("t1", "sendLink", None)
    assert result["ok"] is True and result["say"] == "Done, I've sent the link on WhatsApp." and "said" not in result
    assert "word for word" in result["instruction"] and result["say"] in result["instruction"]
    assert ctl.tool_calls == [("c1", "sendLink", {"channel": "whatsapp"})]
    assert rt.end is not None and rt.end.reason == "tool_end" and rt.end.expect_speech_s == 4.0
    assert client.texts == []


async def test_an_end_without_a_say_is_silent_and_hangs_up_promptly(settings: Settings) -> None:
    rt = runtime(settings, ToolController(ToolResult(ok=True, end=True)))
    b, _, client = bridge(rt)
    await tool_call(b, "optOut")
    assert client.results[0][3] == "SILENT"
    assert rt.end is not None and rt.end.expect_speech_s == 0.5


async def test_words_over_the_goodbye_call_the_end_off(settings: Settings) -> None:
    rt = runtime(settings, ToolController(ToolResult(ok=True, end=True)))
    b, _, _ = bridge(rt)
    b.greeting = "done"
    await tool_call(b, "endCall")
    await b.on_event({"type": "transcript", "role": "user", "text": "Bye."})
    assert rt.end is not None  # said before it
    rt.end.talked_over = True
    for piece in (" Thank you.", " சரி", "ங்க."):  # the answer to it, whose last word comes in two
        await b.on_event({"type": "transcript", "role": "user", "text": piece})
        assert rt.end is not None
    await b.on_event({"type": "transcript", "role": "user", "text": " One more thing."})
    assert rt.end is None and not rt.turn.ending


async def test_a_failed_tool_is_not_reported_as_done(settings: Settings) -> None:
    rt = runtime(settings, ToolController(ToolResult(ok=False, error="That slot is taken.")))
    b, _, client = bridge(rt)
    await tool_call(b, "bookDemo", {"day": "monday"})
    assert client.results[0][2:] == ({"ok": False, "error": "That slot is taken."}, None) and rt.end is None


async def test_the_per_turn_tool_cap_resets_when_the_caller_speaks(settings: Settings) -> None:
    rt = runtime(settings, maxToolCallsPerTurn=1)
    b, _, client = bridge(rt)
    await tool_call(b, "lookup", cid="1")
    await tool_call(b, "lookup", cid="2")
    assert client.results[1][2]["error"] == TURN_LIMIT_RESULT["error"]
    await b.on_event({"type": "transcript", "role": "user", "text": "And the price?"})
    await tool_call(b, "lookup", cid="3")
    assert client.results[2][2] == {"ok": True}


SAVE = {"name": "addDetails", "description": "Save it.", "input_schema": {"type": "object", "properties": {}}, "quiet": True}


def test_only_a_quiet_tool_lets_the_model_talk_on() -> None:
    lookup = {**SAVE, "name": "lookup", "quiet": False}
    assert [(t["name"], t.get("behavior")) for t in le.live_tools([SAVE, lookup])] == [("addDetails", "NON_BLOCKING"), ("lookup", None)]


@pytest.mark.parametrize("words", ["before", "after", "none"])
async def test_a_quiet_tool_is_answered_in_silence_unless_the_reply_had_no_words(settings: Settings, words: str) -> None:
    rt = runtime(settings, ToolController(ToolResult(ok=True, data={"saved": ["hours"]})), tools=[SAVE])
    b, _, client = bridge(rt)
    b.greeting = "done"
    if words == "before":
        await b.on_audio(b"\x01\x00" * 480)
    await b.on_event({"type": "tool_call", "calls": [{"id": "q1", "name": "addDetails", "args": {}}]})
    await asyncio.sleep(0.01)
    if words == "after":
        assert client.results == []  # nobody knows yet
        await b.on_audio(b"\x01\x00" * 480)
    await b.on_event({"type": "turn_complete"})
    await until(lambda: client.results)
    ((cid, name, result, scheduling),) = client.results
    assert (cid, name) == ("q1", "addDetails")
    if words == "none":
        assert scheduling == "WHEN_IDLE" and result == NOTED_RESULT
    else:
        assert scheduling == "SILENT" and result["ok"] is True and "note" not in result


async def test_what_they_told_is_saved_when_they_talk_over_the_reply(settings: Settings) -> None:
    ctl = ToolController(ToolResult(ok=True))
    b, _, client = bridge(runtime(settings, ctl, tools=[SAVE]))
    b.greeting = "done"
    await b.on_event({"type": "tool_call", "calls": [{"id": "q2", "name": "addDetails", "args": {"hours": "9 to 9"}}]})
    await b.on_event({"type": "tool_cancel", "ids": ["q2"]})
    await asyncio.sleep(0.02)
    assert ctl.tool_calls == [("c1", "addDetails", {"hours": "9 to 9"})] and client.results == []


async def test_a_cancelled_tool_sends_no_result(settings: Settings) -> None:
    release = asyncio.Event()

    class Slow(FakeController):
        async def call_tool(self, *_: Any, **__: Any) -> ToolResult:
            await release.wait()
            return ToolResult(ok=True)

    rt = runtime(settings, Slow())
    b, _, client = bridge(rt)
    await b.on_event({"type": "tool_call", "calls": [{"id": "t9", "name": "lookup", "args": {}}]})
    await asyncio.sleep(0.01)
    task = b.tools["t9"]
    assert rt.turn.tools_in_flight == 1
    await b.on_event({"type": "tool_cancel", "ids": ["t9"]})
    with pytest.raises(asyncio.CancelledError):
        await task
    assert client.results == [] and rt.turn.tools_in_flight == 0
    release.set()
    await asyncio.sleep(0)


# ── usage and the end of a session ──


async def test_live_usage_lands_in_the_terminal_report(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, _ = bridge(rt)
    await b.on_event({"type": "usage", "usage": USAGE})
    report = usage_report(rt.call, 30)
    assert set(report) == {"live"}
    live = report["live"]
    assert (live["provider"], live["model"], live["costInr"], live["units"]) == ("google", "gemini-live-1", 1.25, USAGE["units"])
    assert live["tokens"]["audioOut"] == 900 and live["audioSeconds"]["in"] == 12.5


@pytest.mark.parametrize("order", [[True, False], [False, True]], ids=["dropped first", "dropped last"])
def test_a_session_dropped_while_it_rang_is_counted_beside_the_calls_own(settings: Settings, order: list[bool]) -> None:
    call = runtime(settings).call
    for dropped in order:
        le.count_live(call, {**USAGE, "costInr": 0.25}, dropped)
        le.count_live(call, USAGE, dropped)  # running totals: the latest stands
    live = call.usage["live"]
    assert (live["costInr"], live["tokens"]["audioOut"], live["audioSeconds"]["in"]) == (2.5, 1800, 25.0)
    assert live["units"] == USAGE["units"] * 2


@pytest.mark.parametrize(
    ("code", "reason"),
    [(4502, "live_upstream_error"), (4409, "live_provider_inactive"), (4402, "live_budget_exhausted"),
     (1001, "live_gateway_shutdown"), (None, "live_connection_lost")],
)
async def test_the_gateway_closing_fails_the_call(settings: Settings, code: int | None, reason: str) -> None:
    rt = runtime(settings)
    b, _, client = bridge(rt)
    client.close_code = code
    await b.on_closed()
    assert rt.call.outcome == Outcome.ERROR and rt.call.error_reason == reason and not b.alive
    assert rt.end is not None and rt.end.deadline == rt.end.at  # nobody left to apologise: hang up now


async def test_with_a_speech_engine_the_apology_is_said_after_live_is_gone(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, client = bridge(rt)
    rt.tts = FakeTTS()
    b.tts_usage = {"provider": "sarvam", "model": "bulbul:v3", "chars": 0}
    client.close_code = 4502
    await b.on_closed()
    said = rt.tts.frames
    assert len(said) == 1 and isinstance(said[0], TTSSpeakFrame) and not said[0].interruptible
    assert said[0].text == phrases.apology("hi") and client.texts == []
    assert rt.call.usage["tts"]["provider"] == "sarvam"


async def test_a_normal_close_ends_the_call_without_an_error(settings: Settings) -> None:
    rt = runtime(settings)
    b, _, client = bridge(rt)
    client.close_code = 1000
    await b.on_closed()
    assert rt.call.outcome is None and rt.end is not None and rt.end.reason == "live_closed"


async def test_a_session_end_to_end_against_the_gateway_socket(settings: Settings) -> None:
    async def script(ws: Any, gw: FakeGateway) -> None:
        await ws.send(tone(24000, 0.1))
        await ws.send(json.dumps({"type": "transcript", "role": "assistant", "text": "Namaste!"}))
        await ws.send(json.dumps({"type": "turn_complete"}))
        await ws.send(json.dumps({"type": "usage", "usage": USAGE}))
        gw.audio.append(await ws.recv())  # the caller's first 40 ms
        await ws.send(json.dumps({"type": "error", "code": "upstream_error", "message": "upstream went away"}))
        await ws.send(json.dumps({"type": "closed", "code": 4502, "reason": "upstream_error", "usage": USAGE}))
        await ws.close(4502, "upstream_error")

    rt = runtime(settings)
    async with FakeGateway(script=script) as gw:
        client = gl.LiveClient(gl.live_url(gw.url, "google", "gemini-live-1"), "tok")
        ready = await client.connect(le.start_message(settings, rt.session, LIVE))
        b, out, _ = bridge(rt, client, ready)
        b.greeting = "done"
        b.start()
        await b.on_input_audio(tone(16000, 0.05), 16000)
        await asyncio.wait_for(asyncio.shield(b.tasks[0]), 5)
        await b.stop()
    assert len(gw.audio[0]) == 1280
    assert any(isinstance(f, TTSAudioRawFrame) and f.sample_rate == 8000 for f in out.frames)
    assert rt.bot_text == ["Namaste!"] and client.errors == ["upstream_error"]
    assert rt.call.error_reason == "live_upstream_error" and rt.call.usage["live"]["costInr"] == 1.25


async def test_ending_the_call_closes_the_session_and_keeps_its_final_usage(settings: Settings) -> None:
    rt = runtime(settings)
    async with FakeGateway() as gw:
        client = gl.LiveClient(gl.live_url(gw.url, "google", "gemini-live-1"), "tok")
        ready = await client.connect(le.start_message(settings, rt.session, LIVE))
        b, _, _ = bridge(rt, client, ready)
        b.start()
        await b.stop()
    assert {"type": "close"} in gw.json and client.close_code == 1000
    assert rt.call.outcome is None and rt.call.usage["live"]["costInr"] == 1.25


# ── picking the engine ──


@pytest.fixture
def pipeline_runs(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    ran: list[Any] = []

    async def fake(_ws: Any, prt: Any, _serializer: Any) -> None:
        ran.append(prt)

    monkeypatch.setattr(pl, "run_pipeline", fake)
    return ran


async def test_a_session_without_live_runs_the_pipeline(settings: Settings, pipeline_runs: list[Any]) -> None:
    rt = runtime(settings, voiceEngine={"kind": "pipeline"})
    await le.run_call(object(), rt, None)
    assert pipeline_runs == [rt]


async def test_live_without_the_gateway_env_falls_back_to_the_pipeline(settings: Settings, pipeline_runs: list[Any]) -> None:
    rt = runtime(settings, voiceEngine=LIVE)
    await le.run_call(object(), rt, None)
    assert pipeline_runs == [rt] and rt.call.outcome is None and rt.live is None


async def test_a_refused_handshake_falls_back_to_the_pipeline(settings: Settings, pipeline_runs: list[Any]) -> None:
    async with FakeGateway(refuse=(409, json.dumps({"error": "off", "code": "provider_inactive"}))) as gw:
        rt = runtime(replace(settings, ai_gateway_url=gw.url, ai_gateway_token="tok"), voiceEngine={"kind": "gemini_live", "model": "gemini-live-2"})
        await le.run_call(object(), rt, None)
    assert pipeline_runs == [rt] and "model=gemini-live-2" in gw.requests[0][0]


async def test_live_refused_with_no_pipeline_ends_in_one_error_after_the_apology(
    settings: Settings, pipeline_runs: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    said: list[str] = []

    async def apology(_ws: Any, _serializer: Any, _cfg: Any, _s: Any, language: str, text: str | None = None) -> None:
        said.append(language)

    monkeypatch.setattr(pl, "run_apology_only", apology)
    rt = runtime(replace(settings, anthropic_api_key=""), voiceEngine=LIVE)
    assert rt.cfg.missing()  # no Claude: the pipeline can't run
    await le.run_call(object(), rt, None)
    assert pipeline_runs == [] and said == ["hi"]
    assert rt.call.outcome == Outcome.ERROR and rt.call.error_reason == "live_not_configured"


async def test_a_live_call_wires_up_without_network(settings: Settings) -> None:
    """Builds the Live pipeline against the pinned pipecat (nothing connects until a StartFrame)."""
    rt = runtime(settings, voiceEngine=LIVE)
    vad = rt.greeting.models["live"] = le.live_vad(settings)
    built, b = le.build_live(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"), FakeClient(), None)
    assert vad.on_window == rt.greeting.heard  # the greeting waits for their hello
    assert built.worker is rt.worker and rt.live is b and rt.dispatcher is not None and rt.audiobuffer is built.audiobuffer
    assert set(rt.call.usage) == {"live"} and rt.tts is not None  # Sarvam is set up: the apology has a voice


async def test_the_apologys_voice_is_given_up_only_when_it_cannot_connect_again(settings: Settings) -> None:
    rt = runtime(settings, voiceEngine=LIVE)
    built, _ = le.build_live(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"), FakeClient(), None)
    voice = rt.tts
    on_error = built.worker._event_handlers["on_pipeline_error"].handlers[-1]
    await on_error(built.worker, SimpleNamespace(error="refused", fatal=False, processor=voice))
    assert rt.tts is voice
    await voice.set_usable(False)
    await on_error(built.worker, SimpleNamespace(error="the key is not valid", fatal=False, processor=voice))
    assert rt.tts is None and rt.end is None and rt.call.outcome is None  # the call goes on without it


async def test_a_session_whose_call_cannot_be_built_is_closed(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    closed: list[bool] = []

    class Client(FakeClient):
        async def close(self) -> None:
            closed.append(True)

    def broken(*_a: Any) -> None:
        raise ValueError("no serializer")

    monkeypatch.setattr(le, "build_live", broken)
    with pytest.raises(ValueError, match="no serializer"):
        await le.run_live(object(), runtime(settings, voiceEngine=LIVE), None, Client(), None)
    assert closed == [True]


# ── while the phone rings ──


async def greets(ws: Any, gw: FakeGateway) -> None:
    """The model: takes what it is asked to say, and says it."""
    gw.json.append(json.loads(await ws.recv()))
    await ws.send(tone(24000, 0.2))
    await ws.send(json.dumps({"type": "transcript", "role": "assistant", "text": "Namaste!"}))
    await ws.send(json.dumps({"type": "turn_complete"}))


async def lost(ws: Any, _gw: FakeGateway) -> None:
    await ws.recv()
    await ws.send(json.dumps({"type": "usage", "usage": USAGE}))
    await ws.close(4502, "upstream_error")


async def mute(ws: Any, _gw: FakeGateway) -> None:
    """A model that takes what it is asked to say, and says nothing."""
    await ws.recv()


@pytest.fixture
def ring(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> Callable[[FakeGateway], pl.CallRuntime]:
    """Rings with a Live call: its greeting is being made."""
    monkeypatch.setattr(le, "live_vad", lambda _s: "vad")

    def start(gw: FakeGateway) -> pl.CallRuntime:
        s = replace(settings, ai_gateway_url=gw.url, ai_gateway_token="tok")
        rt = runtime(s, voiceEngine=LIVE)
        session = asyncio.get_running_loop().create_future()
        session.set_result(rt.session)
        rt.greeting = prepare(rt.call, rt.cfg, s, session, Provider().http)  # type: ignore[arg-type]
        return rt

    return start


async def test_live_says_the_greeting_while_it_rings_and_the_call_keeps_it_for_its_turn(ring: Any) -> None:
    async with FakeGateway(script=greets) as gw:
        rt = ring(gw)
        client, why = await rt.greeting.take_live()
        assert why is None and client.audio_ms is not None  # it has begun to say it
        b, out, _ = bridge(rt, client, client.ready)
        b.start()
        await asyncio.sleep(0.05)
        assert out.frames == []
        await b.greet(rt.session.greeting)
        await until(lambda: b.greeting == "said")
        await b.stop()
    assert [m["type"] for m in gw.json] == ["start", "text", "close"]  # asked for once
    assert gw.json[0]["maxSeconds"] == 995 and rt.session.greeting in gw.json[1]["text"]
    assert isinstance(out.frames[0], TTSStartedFrame) and isinstance(out.frames[-1], TTSStoppedFrame)
    assert any(isinstance(f, TTSAudioRawFrame) for f in out.frames) and not any(f.interruptible for f in out.frames)
    assert rt.bot_text == ["Namaste!"] and rt.call.usage["live"]["costInr"] == 1.25


async def test_a_live_session_nobody_answers_is_closed_and_what_it_spent_is_counted(ring: Any) -> None:
    async with FakeGateway(script=greets) as gw:
        rt = ring(gw)
        await until(lambda: rt.greeting.live is not None)
        await rt.greeting.close()
    assert gw.json[-1] == {"type": "close"} and rt.greeting.live is None
    assert rt.call.usage["live"]["costInr"] == 1.25


async def test_a_ringing_session_is_kept_from_idling_out_but_not_for_ever(ring: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gl, "STAY_S", 0.01)
    monkeypatch.setattr(gl, "STAY_TIMES", 2)
    async with FakeGateway(script=greets) as gw:
        rt = ring(gw)
        await until(lambda: len(gw.json) == 4)
        await asyncio.sleep(0.05)
        await rt.greeting.close()
    assert [m["type"] for m in gw.json] == ["start", "text", "audio_end", "audio_end", "close"]


@pytest.mark.parametrize(
    ("gateway", "spent"),
    [
        ({"refuse": (409, json.dumps({"error": "off", "code": "provider_inactive"}))}, {"tts"}),
        ({"script": lost}, {"tts", "live"}),
        ({"script": mute}, {"tts", "live"}),
    ],
    ids=["refused", "lost", "silent"],
)
async def test_a_live_session_gone_while_it_rings_leaves_the_pipeline_a_greeting_made_ahead(
    ring: Any, pipeline_runs: list[Any], monkeypatch: pytest.MonkeyPatch, gateway: dict[str, Any], spent: set[str]
) -> None:
    monkeypatch.setattr(greeting, "LIVE_SILENT_S", 0.3)
    async with FakeGateway(**gateway) as gw:
        rt = ring(gw)
        await until(lambda: rt.greeting._voice.done())
        await le.run_call(object(), rt, None)
        assert pipeline_runs == [rt] and rt.greeting.live is None and len(gw.requests) == 1  # not tried again
        assert await rt.greeting.take_audio("sarvam", 0) is not None
        await rt.greeting.close()  # with the session that is still being ended
    assert set(rt.call.usage) == spent
    assert gateway.get("script") is not mute or gw.json[-1] == {"type": "close"}


@pytest.mark.parametrize("script", [lost, mute])
async def test_a_live_session_that_never_speaks_gives_way_however_soon_they_pick_up(
    ring: Any, pipeline_runs: list[Any], monkeypatch: pytest.MonkeyPatch, script: Any
) -> None:
    monkeypatch.setattr(greeting, "LIVE_SILENT_S", 0.3)
    async with FakeGateway(script=script) as gw:
        rt = ring(gw)
        await le.run_call(object(), rt, None)  # it isn't even open yet
        assert pipeline_runs == [rt] and rt.greeting.live is None and len(gw.requests) == 1
        await rt.greeting.close()
    assert "live" in rt.call.usage


async def test_with_no_pipeline_a_session_refused_while_it_rang_is_tried_once_more(
    settings: Settings, ring: Any, pipeline_runs: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    ran: list[Any] = []

    async def run_live(_ws: Any, rt: Any, _serializer: Any, client: Any, _ready: Any) -> None:
        ran.append(rt)
        await client.close()

    monkeypatch.setattr(le, "run_live", run_live)
    async with FakeGateway(refuse=(503, json.dumps({"error": "too many sessions", "code": "session_limit"}))) as gw:
        rt = ring(gw)
        rt.cfg = merge(None, replace(settings, anthropic_api_key=""))
        assert rt.cfg.missing()
        await until(lambda: rt.greeting._voice.done())
        gw.refuse = None
        await le.run_call(object(), rt, None)
    assert ran == [rt] and pipeline_runs == [] and len(gw.requests) == 2 and rt.call.outcome is None


async def test_a_live_call_opens_with_the_greeting_said_while_it_rang(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    from pipecat.services.sarvam.tts import SarvamTTSService

    async def never(_service: Any) -> None:
        await asyncio.Event().wait()

    monkeypatch.setattr(SarvamTTSService, "_connect", never)  # the voice for the apology
    monkeypatch.setattr(greeting, "prepare", prepare)
    ctl = FakeController(make_session(voiceEngine=LIVE))
    async with asyncio.timeout(60), FakeGateway(script=greets) as gw:
        s = replace(settings, ws_key="wk", greeting_delay_s=0.05, ai_gateway_url=gw.url, ai_gateway_token="tok")
        svc = service(s, Provider(), ctl)
        async with serving(s, svc) as url:
            await svc.place("call-1", CALLER, s.exotel_caller_id, "hi")
            call, rt = svc.registry.get("call-1"), svc.runtimes["call-1"]
            await until(lambda: rt.greeting.live is not None and rt.greeting.live.audio_ms is not None)
            async with connect(f"{url}/ws/exotel?k=wk") as phone:
                for m in EXOTEL_HANDSHAKE:
                    await phone.send(json.dumps(m))
                await next_audio(phone)
                assert not rt.pipeline_rt.gate.open  # nothing is recorded yet
                await until(lambda: rt.pipeline_rt.gate.open)
            await until(lambda: call.pipeline_done)  # type: ignore[union-attr]
            await svc.on_status("call-1", COMPLETED)
    assert [m["type"] for m in gw.json] == ["start", "text", "close"]
    data = ctl.events[-1][2]
    assert [t["text"] for t in data["transcript"]] == ["Namaste!"] and data["usage"]["live"]["costInr"] == 1.25
    assert data["metrics"]["greetingDelayMs"] >= 50 and data["metrics"]["helloReplyMs"] is None
