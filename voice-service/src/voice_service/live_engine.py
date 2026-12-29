"""Gemini Live through the AI gateway: one speech-to-speech model in place of STT -> user turn -> Claude -> TTS, for a
session whose `voiceEngine.kind` is `gemini_live`:

  telephony WS in -> Silero VAD -> [fallback TTS] -> LiveBridge (16 kHz up, 24 kHz -> 8 kHz down) -> telephony WS out
  -> recorder (gated)

Everything around the model is the pipeline's: CallRuntime, CallObserver, the ticker (silence, dead air, voicemail, time
limit, background results), the recording gate, the tool dispatcher, transcript and trace. The gateway's server VAD drives
turn-taking; the local VAD only feeds voicemail, silence and turn state. The greeting plays first and in full: caller audio
is held until it has played, or the model went quiet in the middle of it. The session opens, and the model says the greeting,
while the phone still rings (greeting.py, which gives the call to the pipeline when the model says nothing); a call picked up
before that opens its own. The fallback TTS (when Sarvam or Azure is set up) only says the apology once Live is gone.
"""

from __future__ import annotations

import asyncio
import time
from contextlib import suppress
from typing import Any

from pipecat.audio.utils import create_stream_resampler
from pipecat.frames.frames import (
    BotStoppedSpeakingFrame,
    CancelFrame,
    EndFrame,
    InputAudioRawFrame,
    StartFrame,
    TTSAudioRawFrame,
    TTSStartedFrame,
    TTSStoppedFrame,
    VADUserStartedSpeakingFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from websockets.exceptions import ConnectionClosed

from . import pipeline as pl
from .calls import Call, Outcome
from .controller import Session
from .gateway_live import LiveAhead, LiveClient, LiveReady, LiveRefused, close_reason, live_url
from .greeting import says_bye
from .log import get_logger, mask_text
from .our_name import respell
from .recording import CallRecorder
from .tools import FAILED_RESULT, NOTED_RESULT, ToolOutcome, tool_meta, tool_schemas
from .voicemail import Verdict

log = get_logger("voice.live")

LIVE_KIND = "gemini_live"
WORDS_S = 1.0  # a reply that has called a quiet tool begins to sound, or is over, by then
INPUT_RATE = 16000
LINE_RATE = 8000  # what the telephony transport plays
CHUNK_MS = 40  # caller audio goes up in 40 ms messages (the gateway takes 20-100 ms)
MAX_QUEUED = 50  # 2 s of caller audio waiting on a slow gateway; older chunks are dropped
GREETING_MAX_S = 30.0  # the line opens by then whatever the greeting did
GREETING_PROMPT = "Start the call: say exactly this, word for word, and nothing else: {text}"
SAY_PROMPT = "[Say exactly this to the caller, word for word, and nothing else: {text}]"
SAY_INSTRUCTION = "Say exactly this to the caller now, word for word, and nothing else: {text}"


def live_wanted(session: Session) -> dict[str, Any] | None:
    """The session's voiceEngine when it asks for Gemini Live; None (or kind `pipeline`) keeps the pipeline."""
    v = session.extra("voiceEngine")
    return v if isinstance(v, dict) and v.get("kind") == LIVE_KIND else None


def live_language(code: str) -> str:
    """Live takes bare codes for Indian languages and en-IN for English."""
    base = (code or "en").split("-")[0].lower()
    return base if base in pl.SUPPORTED_LANGS and base != "en" else "en-IN"


def quiet_tools(tools: list[dict[str, Any]]) -> set[str]:
    """Those whose result decides nothing for the talk (`quiet`, tools.py)."""
    return {name for name, m in tool_meta(tools).items() if m.quiet and not m.background}


def live_tools(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out, quiet = [], quiet_tools(tools)
    for t in tool_schemas(tools):
        d: dict[str, Any] = {"name": t["name"], "description": t["description"]}
        if t["properties"]:
            d["parameters"] = {"type": "object", "properties": t["properties"], "required": t["required"]}
        if t["name"] in quiet:
            d["behavior"] = "NON_BLOCKING"
        out.append(d)
    return out


def start_message(s: Any, session: Session, want: dict[str, Any]) -> dict[str, Any]:
    """The gateway's `start`: the persona prompt unchanged, the session's tools, language and VAD knobs."""
    vad: dict[str, Any] = {"silenceMs": s.live_silence_ms, "prefixMs": s.live_prefix_ms}
    if s.live_start_sensitivity:
        vad["startSensitivity"] = s.live_start_sensitivity
    if s.live_end_sensitivity:
        vad["endSensitivity"] = s.live_end_sensitivity
    msg: dict[str, Any] = {
        "instructions": session.systemPrompt,
        "tools": live_tools(session.tools),
        "language": live_language(session.language),
        "inputRate": INPUT_RATE,
        "transcribe": True,
        "maxSeconds": int(s.max_call_ceiling_s) + s.ring_timeout_s + 60,  # it may open while the phone still rings
        "vad": vad,
    }
    voice = str(want.get("voice") or s.live_voice or "").strip()
    if voice:
        msg["voice"] = voice
    return msg


def live_result(outcome: ToolOutcome) -> tuple[dict[str, Any], str | None]:
    """A dispatched tool's result for the model, and its scheduling. A controller `say` is for the model to speak
    verbatim; an end without one is silent."""
    result = {k: v for k, v in outcome.result.items() if k != "said"}
    if outcome.say:
        result["say"] = outcome.say
        result["instruction"] = SAY_INSTRUCTION.format(text=outcome.say)
        return result, None
    if outcome.end or outcome.redial_language:
        return result, "SILENT"
    return result, None


def _num(v: Any) -> float:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else 0.0


def _sum(parts: list[Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for part in parts:
        for k, v in (part or {}).items():
            if isinstance(v, (int, float)):
                out[k] = out.get(k, 0) + v
    return out


def count_live(call: Call, u: Any, dropped: bool = False) -> None:
    """A session's running total, as the gateway reports it, into the call's usage. A session `dropped` while the phone rang
    is counted beside the call's own, whichever reports last."""
    if not isinstance(u, dict):
        return
    call.live_spent[dropped] = u
    spent = [call.live_spent[k] for k in (True, False) if k in call.live_spent]
    live = call.usage.setdefault("live", {"provider": "google", "model": "*"})
    live.update(
        provider=str(spent[-1].get("provider") or live.get("provider") or "google"),
        model=str(spent[-1].get("model") or live.get("model") or "*"),
        units=[x for s in spent for x in s.get("units") or [] if isinstance(x, dict)],
        costInr=sum(_num(s.get("costInr")) for s in spent),
        tokens=_sum([s.get("tokens") for s in spent]),
        audioSeconds=_sum([s.get("audioSeconds") for s in spent]),
    )


def live_vad(s: Any) -> Any:
    from pipecat.audio.vad.vad_analyzer import VADParams

    from .speech_services import CallVAD

    return CallVAD(params=VADParams(start_secs=s.vad_start_s, stop_secs=max(0.2, s.live_silence_ms / 1000)))


class LiveBridge(FrameProcessor):
    """Caller audio up to the gateway, the model's audio down the line, its events into the call's state machines."""

    def __init__(self, rt: pl.CallRuntime, client: Any, ready: LiveReady | None = None, tts_usage: dict[str, Any] | None = None, **kw: Any) -> None:
        super().__init__(**kw)
        self.rt = rt
        self.client = client
        self.input_rate = ready.input_rate if ready and ready.input_rate else INPUT_RATE
        self.model_rate = ready.output_rate if ready and ready.output_rate else 24000
        self.chunk_bytes = self.input_rate * 2 * CHUNK_MS // 1000
        self.tts_usage = tts_usage
        self.alive = True
        self.closing = False
        self.greeting = "pending"  # pending -> asked -> speaking -> said -> done (or failed)
        self.asked_at = 0.0
        self.said_at = 0.0
        self.responding = False  # model audio of this turn is going down the line
        self.opening = False  # and that turn is the greeting
        self.heard = False  # a user transcript arrived since the caller started speaking
        self.user_text = ""
        self.user_at: float | None = None
        self.vm_text = ""
        self.pcm = bytearray()
        self.audio_q: asyncio.Queue[bytes] = asyncio.Queue(maxsize=MAX_QUEUED)
        self.dropped = 0
        self.tools: dict[str, asyncio.Task[None]] = {}
        self.quiet = quiet_tools(rt.session.tools)
        self.unheard: set[str] = set()  # quiet calls the model no longer wants an answer to
        self.worded: asyncio.Future[bool] | None = None  # whether the reply going on has words, for a quiet tool it calls
        self.tasks: list[asyncio.Task[None]] = []
        self.up = create_stream_resampler(clear_after_secs=None)
        self.down = create_stream_resampler(clear_after_secs=None)

    @property
    def listening(self) -> bool:
        return self.greeting == "done" and self.alive and not self.closing

    def can_speak(self) -> bool:
        return self.alive or self.rt.tts is not None

    # ── CallRuntime hooks ──

    async def speak(self, text: str, interruptible: bool = True) -> bool:
        """A line for the caller (filler, say, apology). False: the fallback TTS (or nobody) says it instead."""
        if (not interruptible or not self.alive) and self.rt.tts is not None:
            if self.tts_usage is not None:
                self.rt.call.usage.setdefault("tts", dict(self.tts_usage))
            return False  # the apology: the fallback engine is surer than a model that may be stuck
        if not self.alive:
            return False
        await self.send_text(SAY_PROMPT.format(text=text))
        return True

    async def note(self, text: str) -> None:
        if self.alive:
            await self.send_text(text)

    async def greet(self, text: str) -> None:
        if not text.strip():
            self.open_line(time.monotonic())
            return
        self.greeting, self.asked_at = "asked", time.monotonic()
        if isinstance(self.client, LiveAhead):
            self.client.release()  # it was asked while the phone rang
        else:
            await self.send_text(GREETING_PROMPT.format(text=text))

    async def send_text(self, text: str) -> None:
        try:
            await self.client.text(text)
        except ConnectionClosed:
            pass  # the receive loop reports the close

    # ── frames ──

    async def process_frame(self, frame: Any, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if isinstance(frame, StartFrame):
            await self.push_frame(frame, direction)
            self.start()
            return
        if isinstance(frame, (EndFrame, CancelFrame)):
            await self.stop()
            await self.push_frame(frame, direction)
            return
        if isinstance(frame, InputAudioRawFrame):
            await self.push_frame(frame, direction)  # on to the observer, beep detection and the recorder
            await self.on_input_audio(frame.audio, frame.sample_rate)
            return
        now = time.monotonic()
        if isinstance(frame, BotStoppedSpeakingFrame) and direction == FrameDirection.UPSTREAM:
            self.on_bot_stopped(now)
        elif isinstance(frame, VADUserStartedSpeakingFrame) and direction == FrameDirection.DOWNSTREAM:
            self.on_user_started(now)
        elif isinstance(frame, VADUserStoppedSpeakingFrame) and direction == FrameDirection.DOWNSTREAM:
            self.on_user_stopped(now)
        await self.push_frame(frame, direction)

    def start(self) -> None:
        if not self.tasks:
            self.tasks = [asyncio.ensure_future(self.receive()), asyncio.ensure_future(self.send_audio())]

    async def stop(self) -> None:
        """Ends the gateway session (its `closed` carries the final usage); safe to call twice."""
        if self.closing:
            return
        self.closing = True
        self.flush_user()
        for t in [*self.tools.values(), *self.tasks[1:]]:  # tools and the audio sender
            t.cancel()
        if self.alive:
            try:
                await asyncio.wait_for(self.client.close(), 1.0)
            except TimeoutError:
                pass
        await self.client.abort()
        if self.tasks and not self.tasks[0].done():
            await asyncio.wait(self.tasks[:1], timeout=0.5)  # the receive loop takes the final usage
            self.tasks[0].cancel()

    async def on_input_audio(self, pcm: bytes, rate: int) -> None:
        """Caller audio goes up only once the greeting has played."""
        if not self.listening:
            return
        self.pcm.extend(await self.up.resample(pcm, rate, self.input_rate))
        while len(self.pcm) >= self.chunk_bytes:
            chunk = bytes(self.pcm[: self.chunk_bytes])
            del self.pcm[: self.chunk_bytes]
            if self.audio_q.full():
                self.audio_q.get_nowait()
                self.dropped += 1
                if self.dropped == 1:
                    log.warning("live audio backing up, dropping the oldest", callId=self.rt.call.call_id)
            self.audio_q.put_nowait(chunk)

    async def send_audio(self) -> None:
        while True:
            chunk = await self.audio_q.get()
            try:
                await self.client.send_audio(chunk)
            except ConnectionClosed:
                return

    def on_bot_stopped(self, now: float) -> None:
        if self.greeting == "said":
            self.open_line(now)
        elif self.greeting == "speaking":  # 3 s without audio: the model went quiet in the middle, they are heard again
            self.rt.greeting.broken, self.responding, self.greeting = True, False, "done"

    def on_user_started(self, now: float) -> None:
        self.heard = False
        if not self.rt.turn.user_speaking:
            self.rt.turn.on_user_started(now)

    def on_user_stopped(self, now: float) -> None:
        if self.rt.turn.user_speaking:
            # A cough or noise the model heard nothing in owes no reply; a transcript arriving later arms it.
            self.rt.turn.on_user_stopped(now, reply_owed=self.heard and self.greeting == "done")

    def open_line(self, now: float) -> None:
        if self.greeting != "done":
            log.info("live greeting played", callId=self.rt.call.call_id, seconds=round(now - self.asked_at, 2) if self.asked_at else 0)
        self.greeting = "done"

    # ── gateway ──

    async def receive(self) -> None:
        try:
            async for msg in self.client.messages():
                try:
                    if isinstance(msg, bytes):
                        await self.on_audio(msg)
                    else:
                        await self.on_event(msg)
                except Exception:  # noqa: BLE001
                    log.exception("live event failed", callId=self.rt.call.call_id)
        finally:
            await self.on_closed()

    async def on_audio(self, pcm: bytes) -> None:
        if self.closing:
            return
        greeting = self.greeting != "done"
        if self.greeting == "asked":
            self.greeting = "speaking"
        if not self.responding:
            self.responding, self.opening = True, greeting
            self.settle(True)
            self.flush_user()
            await self.push_frame(self.keep(TTSStartedFrame(), greeting))
        out = await self.down.resample(pcm, self.model_rate, LINE_RATE)
        if out:
            await self.push_frame(self.keep(TTSAudioRawFrame(audio=out, sample_rate=LINE_RATE, num_channels=1), greeting))

    @staticmethod
    def keep(frame: Any, uninterruptible: bool) -> Any:
        """The greeting's frames survive an interruption."""
        if uninterruptible:
            frame.interruptible = False
        return frame

    async def on_event(self, msg: dict[str, Any]) -> None:
        kind = msg.get("type")
        if kind == "transcript":
            await self.on_transcript(str(msg.get("role") or ""), str(msg.get("text") or ""))
        elif kind == "tool_call":
            for c in msg.get("calls") or []:
                if isinstance(c, dict):
                    self.start_tool(c)
        elif kind == "tool_cancel":
            for i in msg.get("ids") or []:
                task = self.tools.get(str(i))
                if task is not None and task.get_name() in self.quiet:
                    self.unheard.add(str(i))  # what they told is saved, talked over or not
                elif task is not None:
                    task.cancel()
        elif kind == "interrupted":
            await self.on_interrupted()
        elif kind == "turn_complete":
            await self.on_turn_complete()
        elif kind in ("usage", "closed"):
            count_live(self.rt.call, msg.get("usage"))
        elif kind == "resumed":
            log.info("live session resumed", callId=self.rt.call.call_id)
        elif kind == "error":
            log.warning("live error", callId=self.rt.call.call_id, code=str(msg.get("code") or "")[:60])

    async def on_transcript(self, role: str, text: str) -> None:
        if not text:
            return
        rt, now = self.rt, time.monotonic()
        if role == "assistant":
            self.flush_user()
            if rt.bot_text:
                rt.bot_text[-1] += text  # pieces carry their own spacing
            else:
                rt.bot_text.append(text)
            return
        if role != "user":
            return
        if not self.user_text:
            self.user_at = time.time()
            if rt.dispatcher is not None:
                rt.dispatcher.new_turn()
        self.user_text += text
        self.heard = True
        rt.watch.on_transcript()
        if text.strip():
            pl.went_on(rt, self.user_text if says_bye(self.user_text) else text, now)  # a piece may be half a word
        t = rt.turn
        if not (t.user_speaking or t.bot_speaking or self.responding) and t.awaiting_reply_since is None:
            t.awaiting_reply_since, t.filler_played = now, False
        self.vm_text += text
        cut = self.vm_text.rfind(" ")
        if cut > 0:
            words, self.vm_text = self.vm_text[:cut].strip(), self.vm_text[cut:]
            if words and rt.voicemail.on_transcript(words, now) == Verdict.MACHINE:
                await pl.on_voicemail(rt)

    def flush_user(self) -> None:
        """The caller's turn so far into the transcript (it closes when the model answers or the turn completes)."""
        rt = self.rt
        text = respell(self.user_text.strip())  # the model hears the audio itself: only our record is spelt
        if text:
            rt.transcript.add("user", text, now=self.user_at)
            log.debug("user said", callId=rt.call.call_id, text=text)
        if self.vm_text.strip():
            rt.voicemail.on_transcript(self.vm_text.strip(), time.monotonic())
        self.user_text, self.user_at, self.vm_text = "", None, ""

    async def on_interrupted(self) -> None:
        """The caller spoke over the model: drop the queued audio now (the transport flushes, Exotel gets `clear`)."""
        if self.greeting != "done" or self.closing:
            return  # the greeting plays in full
        rt = self.rt
        if rt.turn.bot_speaking and rt.gate.open:
            rt.cut_in = True
        rt.watch.on_interrupted()
        self.settle(True)  # they talk: that is what it answers next
        self.responding = False
        await self.down.reset()
        await self.broadcast_interruption()

    async def on_turn_complete(self) -> None:
        self.settle(self.responding)
        if self.responding:
            self.responding = False
            greeting = self.greeting != "done"
            tail = await self.down.flush()
            if tail:
                await self.push_frame(self.keep(TTSAudioRawFrame(audio=tail, sample_rate=LINE_RATE, num_channels=1), greeting))
            if self.greeting == "speaking":
                self.greeting, self.said_at = "said", time.monotonic()
            if self.opening:
                self.rt.greeting.whole = True
            # Queued behind the audio: the bot stops speaking (and the recording gate opens) when it has played.
            await self.push_frame(self.keep(TTSStoppedFrame(), greeting))
        self.flush_user()

    def start_tool(self, c: dict[str, Any]) -> None:
        cid, name = str(c.get("id") or ""), str(c.get("name") or "")
        if not cid or not name or cid in self.tools or self.closing:
            return
        args = c.get("args") if isinstance(c.get("args"), dict) else {}
        task = asyncio.create_task(self.run_tool(cid, name, args), name=name)
        self.tools[cid] = task
        task.add_done_callback(lambda _t, i=cid: self.tools.pop(i, None))

    def settle(self, worded: bool) -> None:
        if self.worded is not None and not self.worded.done():
            self.worded.set_result(worded)

    async def said_beside(self) -> bool:
        """Whether the reply that calls a quiet tool has words of its own: before the call, or beside it."""
        if self.responding:
            return True
        if self.worded is None or self.worded.done():
            self.worded = asyncio.get_running_loop().create_future()
        await asyncio.wait({self.worded}, timeout=WORDS_S)
        return self.worded.done() and self.worded.result()

    async def run_quiet(self, cid: str, name: str, args: dict[str, Any]) -> None:
        """The model talks on while it runs, and reads the result in silence. One that only called it waits to be asked for
        its words."""
        work = asyncio.ensure_future(self.rt.dispatcher.dispatch(name, args, cid))
        worded = await self.said_beside()
        if not worded:
            await self.answer(cid, name, dict(NOTED_RESULT), "WHEN_IDLE")
        result, _ = live_result(await work)
        if worded:
            await self.answer(cid, name, result, "SILENT")

    async def answer(self, cid: str, name: str, result: dict[str, Any], scheduling: str) -> None:
        if self.alive and not self.closing and cid not in self.unheard:
            await self.client.tool_result(cid, name, result, scheduling)

    async def run_tool(self, cid: str, name: str, args: dict[str, Any]) -> None:
        rt = self.rt
        if name in self.quiet:
            with suppress(ConnectionClosed):
                await self.run_quiet(cid, name, args)
            return
        try:
            outcome = await rt.dispatcher.dispatch(name, args, cid)
        except asyncio.CancelledError:
            rt.note("tool_finished", tool=name[:60], step="wait", detail="cancelled")
            raise
        except Exception:  # noqa: BLE001
            log.exception("live tool failed", callId=rt.call.call_id, tool=name)
            outcome = ToolOutcome(result=dict(FAILED_RESULT))
        result, scheduling = live_result(outcome)
        if not self.alive or self.closing:
            return
        try:
            await self.client.tool_result(cid, name, result, scheduling)
        except ConnectionClosed:
            return
        if outcome.say and rt.end is not None and rt.end.reason in pl.AGENT_ENDS:
            rt.end.at = time.monotonic()  # the closing line is spoken from now

    async def on_closed(self) -> None:
        """The session ended. Ours: nothing to do. The gateway's: 1000 ends the call, anything else fails it."""
        was_alive, self.alive = self.alive, False
        count_live(self.rt.call, getattr(self.client, "final_usage", None))
        if self.closing or not was_alive:
            return
        for t in list(self.tools.values()):
            t.cancel()
        rt = self.rt
        code = getattr(self.client, "close_code", None)
        reason = close_reason(code)
        log.warning("live session closed", callId=rt.call.call_id, code=code, reason=reason)
        if rt.end is not None or rt.stopping:
            return  # already ending: let the closing words play
        if code == 1000:
            if self.greeting != "done":
                rt.gate.drop_notice()  # cut off with the session
            rt.request_end("live_closed", grace_s=3.0, expect_speech_s=0.5)
            return
        await rt.fail(f"live_{reason}")

    async def tick(self, now: float) -> None:
        """The greeting's watchdogs, before the shared tick."""
        rt = self.rt
        if self.greeting == "asked" and now - self.asked_at >= rt.deps.settings.live_greeting_timeout_s:
            self.greeting = "failed"
            log.warning("live greeting never started", callId=rt.call.call_id)
            await rt.fail("live_no_greeting")
        elif self.greeting == "said" and not rt.turn.bot_speaking and now - self.said_at >= 1.0:
            self.open_line(now)  # its bot-stopped frame never came
        elif self.greeting in ("speaking", "said") and now - self.asked_at >= GREETING_MAX_S:
            self.open_line(now)


async def _no_say(_text: str, _ctx: bool) -> None:
    """A tool's `say` goes back in its result for the model to speak."""


async def _no_filler(_text: str) -> None:
    """No filler during a tool: a line sent to the model while it waits on a tool could derail the call."""


def build_live(websocket: Any, rt: pl.CallRuntime, serializer: Any, client: Any, ready: LiveReady | None) -> tuple[pl.Built, LiveBridge]:
    """Wires one Live call (nothing connects until it runs)."""
    from pipecat.frames.frames import ErrorFrame
    from pipecat.pipeline.pipeline import Pipeline
    from pipecat.pipeline.worker import PipelineParams, PipelineWorker
    from pipecat.processors.audio.audio_buffer_processor import AudioBufferProcessor
    from pipecat.processors.audio.vad_processor import VADProcessor
    from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport

    s, cfg, session, call = rt.deps.settings, rt.cfg, rt.session, rt.call
    transport = FastAPIWebsocketTransport(
        websocket=websocket,
        params=FastAPIWebsocketParams(audio_in_enabled=True, audio_out_enabled=True, add_wav_header=False, serializer=serializer),
    )
    # What was spent while the phone rang (the greeting's characters, a session that was dropped) stays counted.
    call.usage.setdefault("live", {
        "provider": (ready.provider if ready else "") or "google", "model": (ready.model if ready else "") or s.live_model,
        "units": [], "costInr": 0.0, "tokens": {}, "audioSeconds": {},
    })
    tts, tts_usage = None, None
    if cfg.sarvam_ready() or cfg.azure_ready():
        try:
            tts, _, tts_usage = pl.call_tts(cfg, s, session)
        except Exception as e:  # noqa: BLE001
            log.warning("no fallback voice for the apology", callId=call.call_id, error=type(e).__name__)
    rt.tts = tts
    bridge = LiveBridge(rt, client, ready, tts_usage)
    rt.live = bridge
    rt.dispatcher = pl.build_dispatcher(rt, _no_say, _no_filler)
    vad = rt.greeting.models.pop("live", None) or live_vad(s)
    vad.on_window = rt.greeting.heard
    recorder = CallRecorder(gate=rt.gate, sample_rate=LINE_RATE)
    audiobuffer = AudioBufferProcessor(num_channels=1, buffer_size=256 * 1024)
    rt.audiobuffer = audiobuffer

    @audiobuffer.event_handler("on_audio_data")
    async def _on_audio(_buf: Any, audio: bytes, sample_rate: int, num_channels: int) -> None:
        recorder.add(audio, sample_rate, num_channels)

    procs = [transport.input(), VADProcessor(vad_analyzer=vad), *([tts] if tts is not None else []), bridge, transport.output(), audiobuffer]
    worker = PipelineWorker(
        Pipeline(procs),
        params=PipelineParams(audio_in_sample_rate=INPUT_RATE, audio_out_sample_rate=LINE_RATE, enable_metrics=True, enable_usage_metrics=True),
        observers=[pl.CallObserver.build(rt)],
        idle_timeout_secs=None,
    )
    rt.worker = worker

    @worker.event_handler("on_pipeline_error")
    async def _on_error(_w: Any, frame: ErrorFrame) -> None:
        proc = getattr(frame, "processor", None)
        detail = mask_text(str(getattr(frame, "error", "") or ""))[:200] or None
        if tts is not None and proc is tts:
            log.warning("fallback voice failed", callId=call.call_id, usable=tts.is_usable)
            if not tts.is_usable:  # else it connects again when it has the apology to say, the only thing it ever says
                rt.tts = None
            return
        rt.note("pipeline_error", detail=detail)
        if bool(getattr(frame, "fatal", False)) or (proc is not None and not getattr(proc, "is_usable", True)):
            await rt.fail("pipeline_error")

    @transport.event_handler("on_client_connected")
    async def _on_connected(_t: Any, _ws: Any) -> None:
        now = time.monotonic()
        rt.turn.start(now)
        rt.voicemail.start(now)
        if not await rt.greeting.my_turn():
            return
        made = getattr(client, "audio_ms", None)
        rt.greeting.source, rt.greeting.made_ms = "live" if made is None else "ready", made
        # The greeting carries the recording notice: it plays in full before recording starts.
        rt.gate.queue_notice()
        await bridge.greet(session.greeting)

    @transport.event_handler("on_client_disconnected")
    async def _on_disconnected(_t: Any, _ws: Any) -> None:
        if not rt.stopping and call.hangup_by is None:
            call.hangup_by, call.end_reason = "caller", rt.end.reason if rt.end else "remote_hangup"
        rt.greeting.stop()
        pl.drop_unheard(rt)
        await worker.cancel(reason="remote_hangup")

    return pl.Built(worker=worker, audiobuffer=audiobuffer, recorder=recorder, llm=None), bridge


async def run_live(websocket: Any, rt: pl.CallRuntime, serializer: Any, client: Any, ready: LiveReady | None) -> None:
    await rt.greeting.loaded()
    try:
        built, bridge = build_live(websocket, rt, serializer, client, ready)
    except Exception:
        await client.close()  # else it stays open, and paid for, until the gateway's idle limit
        raise
    try:
        await pl.drive(rt, built, bridge.tick)
    finally:
        await bridge.stop()


async def connect(call: Call, s: Any, session: Session, client_class: type[LiveClient] = LiveClient) -> tuple[LiveClient | None, str | None]:
    """The call's session at the gateway, or None and why there is none."""
    want = live_wanted(session) or {}
    if not (s.ai_gateway_url and s.ai_gateway_token):
        return None, "not_configured"
    url = live_url(s.ai_gateway_url, str(want.get("provider") or "google"), str(want.get("model") or s.live_model))
    client = client_class(url, s.ai_gateway_token)
    try:
        await client.connect(start_message(s, session, want))
    except LiveRefused as e:
        return None, e.code
    except Exception as e:  # noqa: BLE001
        log.warning("live connect failed", callId=call.call_id, error=type(e).__name__)
        return None, "unreachable"
    return client, None


async def run_call(websocket: Any, rt: pl.CallRuntime, serializer: Any) -> None:
    """The call's engine: Gemini Live when the session asks for it and the gateway takes it, else the pipeline. With no
    usable pipeline a session refused, silent or lost while the phone rang is tried again; refused then too, it is an
    `error` outcome, with the apology when a speech engine can say it."""
    if live_wanted(rt.session) is None:
        await pl.run_pipeline(websocket, rt, serializer)
        return
    s, call, usable = rt.deps.settings, rt.call, not rt.cfg.missing()
    client, why = await rt.greeting.take_live()
    if client is None and (why is None or not usable):
        client, why = await connect(call, s, rt.session)
    if client is not None:
        log.info("speech engines", callId=call.call_id, engine=LIVE_KIND, provider=client.ready.provider, model=client.ready.model)
        await run_live(websocket, rt, serializer, client, client.ready)
        return
    log.warning("live engine unavailable", callId=call.call_id, reason=why, fallback="pipeline" if usable else "none")
    if usable:
        await pl.run_pipeline(websocket, rt, serializer)
        return
    call.outcome, call.error_reason = Outcome.ERROR, f"live_{why}"
    call.hangup_by, call.end_reason = "system", f"live_{why}"
    if rt.cfg.sarvam_ready() or rt.cfg.azure_ready():
        await pl.run_apology_only(websocket, serializer, rt.cfg, s, rt.session.language)
    else:
        await websocket.close()
