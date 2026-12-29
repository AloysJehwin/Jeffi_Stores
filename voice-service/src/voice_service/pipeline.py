"""One call's Pipecat pipeline:

  telephony WS in -> STT (Sarvam saaras or Azure) -> user turn (Silero VAD + Smart Turn) -> Claude -> TTS (Sarvam bulbul
  or Azure)
  -> telephony WS out -> recorder (gated) -> assistant context

Barge-in: the user turn starts on VAD speech after `vad_start_s` and interrupts the bot. End of turn is semantic
(Smart Turn v3 and what they said, turn_taking.py) after `turn_silence_s` of silence, waiting up to `turn_max_wait_s` more
for an unfinished sentence. A CallObserver watches the frames for silence, dead air, voicemail, the recording gate and the
transcript; a ticker turns its state into actions. A ProviderWatch turns a broken STT or LLM that pipecat calls
recoverable into the apology path, and the filler and the apology go straight to TTS so a stuck LLM can't hold them.
The greeting goes the same way, with the audio made while the phone rang when there is any (greeting.py). Nothing is said
before it is heard, a reply to something they said before it included. A greeting that asks them something is itself the reply
to a hello, or to a "who is this?" before it; the model answers everything else they say. While a change they asked for is
made the quiet is filled with prepared lines on it, and their "okay" gets no reply (work.py, work_step, drop_quiet_run).
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from . import phrases
from .calls import Call, Outcome
from .controller import ControllerClient, Session, TranscriptBuffer, iso_now
from .conversation import Action, ProviderWatch, TurnState
from .greeting import Greeting, says_bye
from .llm_client import build_llm_client
from .log import get_logger, mask_text
from .provider_config import VoiceConfig
from .recording import CallRecorder, RecordingGate, Uploader, store_recording
from .model import CONNECTED_NOTE as CONNECTED_NOTE  # noqa: PLC0414 - part of this module as well
from .model import call_context, call_llm, usage_row
from .model import llm_settings as llm_settings  # noqa: PLC0414
from .our_name import respell
from .speech import build_stt, build_tts, chosen_engine, speech_opts, stt_model
from .reaction_words import going
from .reactions import opening, react, reminder
from .talk_metrics import AnswerClock, TalkMetrics
from .tools import ToolDispatcher, max_tool_calls, tool_meta
from .voicemail import Verdict, VoicemailDetector, is_beep
from .work import Change, Work, small_words

log = get_logger("voice.pipeline")

CHECK_IN_NOTE = "[The person has been silent for a while. In one short sentence, check whether they are still there.]"
GOODBYE_NOTE = (
    "[The person is still silent. Say a short, polite goodbye in one sentence, without calling a tool. The call then ends, "
    "unless they speak.]"
)
GOODBYE_WHATSAPP_NOTE = (  # only to someone who agreed to WhatsApp messages
    "[The person is still silent. Say a short, polite goodbye in one sentence, without calling a tool, and mention you'll "
    "follow up on WhatsApp. The call then ends, unless they speak.]"
)
TIME_UP_NOTE = "[The call has reached its time limit. Thank them and say a short goodbye in one sentence.]"
BROKEN_NOTE = (
    "[The greeting broke off, so they may not know who is calling. In a few words say who you are and why you call, then "
    "carry on.]"
)
BACKGROUND_RESULT_NOTE = "[A task you started in the background has finished. When it fits, tell the caller the result in one short sentence, then carry on.]"
NEWS_NOTE = (
    "[What came of something you started a moment ago. The person did not hear this. Don't answer it; use it in what you say "
    "next, and only if it matters to them.]"
)
EMPTY_REPLY_NOTE = "[Your answer had no words, and the person is waiting on the line. Say your next line now, in one or two short sentences.]"
MAX_EMPTY_REPLIES = 2  # in a row that are asked for again; then the silence ends the call as `no_reply`
RESULT_MAX_WAIT_S = 15.0
INTRODUCE_AFTER_S = 0.5  # of quiet: they may be about to speak themselves
CONNECT_WAIT_S = 2.5  # for the voice's connection, when a call's first line has no audio yet: 6 s of silence with START_S
LAST_WORDS_S = 1.5  # at most, once they have hung up, for what they were saying to be transcribed
SECOND_PART_S = 0.3  # and then for the rest of it, when it comes in two parts
HEAR_OUT_S = 10.0  # at most, for what they are saying when the call is to end
MAX_WENT_ON = 3  # ends called off in one call, or a radio behind them could keep it open
HEARD_TURNS = 4  # of theirs, sent with a tool call
HEARD_MAX = 1200  # characters of them, the newest kept

SUPPORTED_LANGS = ("en", "hi", "ta", "te", "kn", "ml", "mr", "bn", "gu")
MAX_ACTIVITY = 200  # trace items per call
AGENT_ENDS = ("tool_end", "redial", "silence", "work_slow")


def pipecat_language(code: str) -> Any:
    from pipecat.transcriptions.language import Language

    base = (code or "en").split("-")[0].lower()
    if base not in SUPPORTED_LANGS:
        base = "en"
    return Language(f"{base}-IN")


@dataclass
class EndRequest:
    at: float
    deadline: float
    reason: str
    expect_speech_s: float = 6.0  # how long to wait for queued speech (a say, an LLM goodbye) to start
    spoke: bool = False  # the bot started speaking after the request
    talked_over: bool = False  # and so did they, or they were speaking already

    def done(self, now: float, bot_speaking: bool, last_bot_stop: float, hearing: bool = False) -> bool:
        """End now? At the deadline; or once the closing speech has played and 0.8 s of quiet followed; or when
        no speech started within `expect_speech_s` of the request, or of the end of the line it came in the middle of.
        Never over what they are saying (`hearing`), for HEAR_OUT_S."""
        if now >= self.deadline:
            return True
        quiet_s = now - max(self.at, last_bot_stop)
        if bot_speaking or (hearing and quiet_s < HEAR_OUT_S):
            return False
        return quiet_s >= (0.8 if self.spoke else self.expect_speech_s)


@dataclass
class CallDeps:
    controller: ControllerClient
    settings: Any  # config.Settings
    uploader: Uploader | None
    post_event: Callable[[str, dict[str, Any]], Awaitable[None]]


@dataclass
class CallRuntime:
    """State shared by the observer, the ticker and the tool dispatcher for one call."""

    call: Call
    session: Session
    cfg: VoiceConfig
    deps: CallDeps
    turn: TurnState
    voicemail: VoicemailDetector
    gate: RecordingGate = field(default_factory=RecordingGate)
    transcript: TranscriptBuffer = field(default_factory=lambda: TranscriptBuffer(batch_size=1))  # turns go out live
    started_at: float = field(default_factory=time.monotonic)
    end: EndRequest | None = None
    last_bot_stop: float = 0.0
    bot_text: list[str] = field(default_factory=list)
    bot_since: float | None = None  # wall clock when the line now playing started
    audio_window: bytearray = field(default_factory=bytearray)
    audio_rate: int = 16000
    worker: Any = None
    audiobuffer: Any = None
    llm: Any = None
    tts: Any = None
    line: Any = None  # the transport's end of the pipeline
    dispatcher: Any = None
    watch: ProviderWatch = field(default_factory=ProviderWatch)
    talk: TalkMetrics = field(default_factory=TalkMetrics)  # conversation timing for the terminal event
    clock: AnswerClock = field(default_factory=AnswerClock)
    failed: bool = False
    fillers: int = 0
    activity: list[dict[str, Any]] = field(default_factory=list)  # trace items not yet sent
    noted: int = 0
    cut_in: bool = False  # the person spoke over the line now playing
    fixed: bool = False  # and that line is only a filler, or the apology: no reply to them
    unsaid: bool = False  # the model has written words that haven't begun to sound
    went_on: int = 0  # ends called off because they did
    stopping: bool = False  # we are ending the call, so a disconnect isn't the caller's
    left: bool = False  # they hung up: nothing is said, and nothing fails, any more
    results: list[tuple[str, str, float]] = field(default_factory=list)  # background tool results to tell: (tool, text, queued at)
    live: Any = None  # live_engine.LiveBridge on a Gemini Live call: lines and notes go to the model
    greeting: Greeting = field(default_factory=Greeting)  # what was made of it while the phone rang, and its cue
    introduce: bool = False  # it broke off: the model is still to say who is calling
    replied: bool = False  # the model has begun a reply
    worded: bool = True  # its run has written words or called a tool; True as well when none is going
    mute: bool = False  # a run ended with neither: asked again with the next tick
    mutes: int = 0  # such runs in a row
    told: bool = False  # it was handed a tool's result, and has said nothing since
    turn_params: Any = None  # the user aggregator's parameters
    work: Work = field(default_factory=Work)  # the changes they asked for on the call
    asking: bool = False  # a note that runs the model is on its way to it
    asked: bool = False  # the model's latest reply asked them something
    cut_reply: bool = False  # their turn began over the model's reply, or with one owed: it gets an answer, small words or not
    quiet: bool = False  # the turn they ended gets no reply (keeps_quiet)
    _quiet_for: tuple[Any, bool] | None = None  # the turn keeps_quiet was last asked about, and its answer

    def __post_init__(self) -> None:
        self.work.language = self.session.language

    def note(self, kind: str, **detail: Any) -> None:
        """A trace item for the controller's call log, sent with the next tick."""
        if self.noted < MAX_ACTIVITY:
            self.noted += 1
            self.activity.append({"kind": kind, "at": iso_now(), **{k: v for k, v in detail.items() if v is not None}})

    async def queue(self, *frames: Any) -> None:
        if self.worker is not None:
            await self.worker.queue_frames(list(frames))

    async def speak(
        self, text: str, append_to_context: bool = True, interruptible: bool = True, direct: bool = False
    ) -> None:
        """`direct` hands the line to TTS itself instead of the top of the pipeline, where it would wait behind an
        LLM still working on (or stuck in) its reply."""
        from pipecat.frames.frames import TTSSpeakFrame

        if self.live is not None and await self.live.speak(text, interruptible):
            return
        f = TTSSpeakFrame(text=text, append_to_context=append_to_context)
        if not interruptible:
            f.interruptible = False
        if direct and self.tts is not None:
            await self.tts.queue_frame(f)
        else:
            await self.queue(f)

    async def filler(self, text: str) -> None:
        self.turn.on_filler_queued()
        await self.speak(text, False, direct=True)

    def queue_result(self, tool: str, text: str) -> None:
        """A background tool finished (POST /calls/{id}/inject): told at the next quiet moment by flush_results."""
        self.results.append((tool[:60], text[:600], time.monotonic()))
        self.note("tool_finished", tool=tool[:60], step="background", detail="ok")

    async def news(self, tool: str, result: dict[str, Any]) -> None:
        """What came of a quiet tool, beside the conversation: the model reads it with the person's next words."""
        from pipecat.frames.frames import LLMMessagesAppendFrame

        if not (self.stopping or self.left or self.live is not None):
            text = f"{NEWS_NOTE}\n{tool}: {json.dumps(result, ensure_ascii=False, default=str)[:1500]}"
            await self.queue(LLMMessagesAppendFrame(messages=[{"role": "developer", "content": text}], run_llm=False))

    async def nudge(self, note: str) -> None:
        from pipecat.frames.frames import LLMMessagesAppendFrame

        if self.live is not None:
            await self.live.note(note)
            return
        self.asking = True
        await self.queue(LLMMessagesAppendFrame(messages=[{"role": "developer", "content": note}], run_llm=True))

    def on_change(self, change: Change) -> None:
        """A change they asked for moved on (POST /calls/{id}/inject): kept in `work`, told with the next tick."""
        if self.work.on(change, time.monotonic()):
            self.note("work", step=change.event, detail=change.label or change.what)

    def keeps_quiet(self, text: str, key: Any) -> bool:
        """Whether their turn gets no reply: only small words ("okay", "hmm") while a change they asked for is made, and it
        neither cut a reply off nor answers a question. The observer and the ReplyHold both ask, and must agree, so it is
        decided once for each turn (`key`)."""
        if self._quiet_for is None or self._quiet_for[0] != key:
            w = self.work
            quiet = self.live is None and self.end is None and w.open and not w.handed_over and not self.cut_reply
            self._quiet_for = (key, quiet and small_words(text))
        return self._quiet_for[1]

    def request_end(self, reason: str, grace_s: float = 12.0, expect_speech_s: float = 6.0) -> None:
        now = time.monotonic()
        if self.end is None:
            self.end = EndRequest(now, now + grace_s, reason, expect_speech_s, talked_over=self.watch.speaking)
            self.turn.ending = True
        elif now + grace_s < self.end.deadline:
            self.end.deadline = now + grace_s  # the more urgent end wins (voicemail, a failure, a hangup)
        self.greeting.stop()
        if self.greeting.started_at is None:
            self.gate.drop_notice()

    async def end_after_speech(self, redial_language: str | None, spoke: bool) -> None:
        if redial_language:
            self.call.redial_language = redial_language
            self.note("redial", language=redial_language)
        # With words to come (a `say`, the model's own goodbye), give them time to start and to finish; else hang up promptly
        # (no dead air).
        to_come = spoke or self.unsaid
        self.request_end("redial" if redial_language else "tool_end", 30.0 if to_come else 15.0, 4.0 if to_come else 0.5)

    def settle(self) -> None:
        """Puts what was said, and when, on the call: it is over, or cut off. Speech still going ends here."""
        flush_bot_text(self)
        self.call.metrics = self.talk.report(time.monotonic(), hello_end=self.greeting.cue.hello_ended_at)
        self.call.transcript = list(self.transcript.turns)

    async def fail(self, reason: str, can_speak: bool = True) -> None:
        """A service broke mid-call: apologise (when TTS still works) and end with an `error` outcome."""
        if self.failed or self.left or self.call.outcome == Outcome.VOICEMAIL:
            return
        self.failed = True
        self.call.outcome = Outcome.ERROR
        self.call.error_reason = reason
        log.warning("call failing", callId=self.call.call_id, reason=reason)
        self.note("failure", reason=reason)
        if self.greeting.finished_at is None:
            self.gate.drop_notice()  # what broke may have cut it off, and the apology would pass for it
        if can_speak and self.live is not None:
            can_speak = self.live.can_speak()
        if can_speak:
            line = phrases.apology(
                self.session.language, self.session.extra("apology"), bool(self.session.extra("consentWhatsApp"))
            )
            await self.speak(line, False, False, direct=True)
            self.request_end(reason, grace_s=8.0)
        else:
            self.request_end(reason, grace_s=0.0)


class CallObserver:
    """Feeds frames into the runtime's state machines. Built lazily so pipecat is imported only when a call runs."""

    @staticmethod
    def build(rt: CallRuntime) -> Any:
        from pipecat.frames.frames import (
            MetricsFrame,
            BotStartedSpeakingFrame,
            BotStoppedSpeakingFrame,
            FunctionCallsStartedFrame,
            InputAudioRawFrame,
            InterruptionFrame,
            LLMContextUserTurnFrame,
            LLMFullResponseEndFrame,
            LLMFullResponseStartFrame,
            LLMTextFrame,
            LLMThoughtStartFrame,
            TranscriptionFrame,
            TTSStartedFrame,
            TTSStoppedFrame,
            TTSTextFrame,
            UserStartedSpeakingFrame,
            UserStoppedSpeakingFrame,
            VADUserStartedSpeakingFrame,
            VADUserStoppedSpeakingFrame,
        )
        from pipecat.observers.base_observer import BaseObserver, FramePushed

        class _Observer(BaseObserver):
            async def on_push_frame(self, data: FramePushed) -> None:
                f = data.frame
                now = time.monotonic()
                if not data.first_push:
                    if isinstance(f, TTSStoppedFrame):  # the transport hands it on once what it ends has been played
                        rt.greeting.voice_ended(f.context_id)
                        await greeted(rt, now)
                    return
                if isinstance(f, InputAudioRawFrame):
                    on_audio(rt, f.audio, f.sample_rate, now)
                    if rt.voicemail.verdict == Verdict.MACHINE:
                        await on_voicemail(rt)
                elif isinstance(f, BotStartedSpeakingFrame):
                    if not rt.turn.bot_speaking:
                        rt.turn.on_bot_started(now)
                        rt.unsaid = rt.unsaid and rt.turn.filler_speaking
                        rt.talk.bot_started(now)
                        rt.bot_since = time.time()
                        if rt.gate.notice_queued:  # the first line after that is the greeting
                            rt.talk.greeting_started(now)
                            rt.greeting.started(now)
                        rt.gate.on_bot_started()
                        if rt.end is not None:
                            rt.end.spoke = True
                        if rt.turn.filler_speaking:
                            rt.clock.sounded(now)
                        else:
                            note_answer(rt, now)
                elif isinstance(f, BotStoppedSpeakingFrame):
                    if rt.turn.bot_speaking:
                        rt.turn.on_bot_stopped(now)
                        rt.talk.bot_stopped(now)
                        rt.last_bot_stop = now
                        flush_bot_text(rt)
                        await greeted(rt, now)
                elif isinstance(f, VADUserStartedSpeakingFrame):
                    rt.voicemail.on_user_started(now)
                    began = now - float(getattr(f, "start_secs", 0.0) or 0.0)
                    rt.watch.on_speech_started(began)
                    if rt.end is not None:
                        rt.end.talked_over = True
                    rt.talk.caller_started(began)
                    rt.clock.caller_started()
                elif isinstance(f, VADUserStoppedSpeakingFrame):
                    rt.voicemail.on_user_stopped(now)
                    ended = now - float(getattr(f, "stop_secs", 0.0) or 0.0)
                    rt.watch.on_speech_stopped(ended)
                    rt.talk.caller_stopped(ended)
                    rt.clock.caller_stopped(ended)
                elif isinstance(f, UserStartedSpeakingFrame):
                    if not rt.turn.user_speaking:  # before what it cuts off is forgotten below
                        rt.cut_reply, rt.quiet, rt.asking = cuts_reply(rt), False, False
                    if rt.turn.bot_speaking and rt.gate.open:
                        rt.cut_in = True
                    rt.watch.on_interrupted()
                    rt.worded, rt.mute, rt.mutes, rt.told = True, False, 0, False
                    if not rt.turn.user_speaking:
                        rt.watch.on_user_turn_started()
                        rt.turn.on_user_started(now)
                elif isinstance(f, LLMContextUserTurnFrame):
                    if not getattr(f, "speculation", False) and rt.keeps_quiet(f.text, (f.timestamp, f.text)):
                        rt.quiet = True
                        rt.turn.awaiting_reply_since = None  # when it came after the end of their turn
                elif isinstance(f, UserStoppedSpeakingFrame):
                    if rt.turn.user_speaking:
                        rt.clock.turn_over(now)
                        heard = rt.watch.on_user_turn_stopped(now)
                        owed = heard and not rt.quiet and not greeting_answers(rt, rt.transcript.said("user"))
                        rt.turn.on_user_stopped(now, reply_owed=owed)
                        if owed:
                            await react(rt)
                            ask_after_empty_turns(rt)
                elif isinstance(f, InterruptionFrame):
                    rt.watch.on_interrupted()
                    rt.unsaid, rt.worded = False, True
                elif isinstance(f, TranscriptionFrame):
                    rt.watch.on_transcript()
                    if rt.dispatcher is not None:
                        rt.dispatcher.new_turn()
                    rt.transcript.add("user", f.text)
                    went_on(rt, f.text, now)
                    log.debug("user said", callId=rt.call.call_id, text=f.text)
                    if rt.voicemail.on_transcript(f.text, now) == Verdict.MACHINE:
                        await on_voicemail(rt)
                elif isinstance(f, TTSTextFrame):
                    if not rt.left:  # else nobody hears it, and it would pass for an answer to their last words
                        ours = not f.append_to_context and (rt.failed or rt.greeting.finished_at is not None)
                        rt.fixed = ours and (rt.fixed or not rt.bot_text)
                        rt.bot_text.append(f.text)
                elif isinstance(f, TTSStartedFrame):
                    rt.greeting.voice_started(f.context_id)
                elif isinstance(f, MetricsFrame):
                    add_usage(rt.call.usage, f.data)
                elif rt.llm is not None and data.source is rt.llm:
                    if isinstance(f, LLMFullResponseStartFrame):
                        rt.replied = True
                        rt.worded, rt.asking, rt.asked = False, False, False
                        rt.watch.on_llm_started(now)
                    elif isinstance(f, (LLMTextFrame, LLMThoughtStartFrame, FunctionCallsStartedFrame, LLMFullResponseEndFrame)):
                        rt.watch.on_llm_output()
                        if isinstance(f, LLMTextFrame) and f.text.strip():
                            rt.asked = rt.asked or "?" in f.text
                            rt.clock.worded(now)
                            rt.unsaid = rt.unsaid or rt.turn.filler_speaking or not rt.turn.bot_speaking
                        if isinstance(f, FunctionCallsStartedFrame) or (isinstance(f, LLMTextFrame) and f.text.strip()):
                            rt.worded, rt.mutes, rt.told = True, 0, False
                        elif isinstance(f, LLMFullResponseEndFrame) and not rt.worded:
                            rt.worded, rt.mute = True, True

        return _Observer()


def cuts_reply(rt: CallRuntime) -> bool:
    """At the start of their turn: it cuts off a reply of the model's (being said, written or awaited, or a tool's), or comes
    after a question of it, so it is answered whatever they say."""
    t = rt.turn
    speaking = t.bot_speaking and not t.filler_speaking  # the lines on the work, and fillers, are no reply
    return speaking or not rt.worded or rt.unsaid or rt.asking or rt.asked or t.awaiting_reply_since is not None or t.tools_in_flight > 0


def drop_quiet_run(rt: CallRuntime, context: Any, turn: Any) -> bool:
    """For the ReplyHold: the model's run for a turn that gets no reply (keeps_quiet) doesn't start, and the words it was for
    come out of the context; as does Pipecat's ask to repeat a turn nothing was heard in, when it cut off a line on the work.
    The work goes on."""
    messages = context.messages
    last = messages[-1] if messages and isinstance(messages[-1], dict) else {}
    content = last.get("content")
    if turn is not None:
        ours = last.get("role") == "user" and isinstance(content, str) and content.endswith(turn.text)
        if getattr(turn, "speculation", False) or not ours or not rt.keeps_quiet(turn.text, (turn.timestamp, turn.text)):
            return False
    else:
        repeat = getattr(getattr(rt.turn_params, "empty_user_turn", None), "interrupted_prompt", None)
        w = rt.work
        if not repeat or last.get("role") != "developer" or content != repeat:
            return False
        if rt.live is not None or rt.end is not None or not w.open or w.handed_over or rt.cut_reply:
            return False
    context.set_messages(messages[:-1])
    rt.note("work", step="quiet")
    return True


def note_answer(rt: CallRuntime, now: float) -> None:
    """The agent begins to answer them: how long they waited, and for what."""
    waited = rt.clock.answered(now)
    if waited:
        log.info("answer", callId=rt.call.call_id, **waited)
        rt.note("answer", **waited)


def add_usage(usage: dict[str, Any], data: list[Any]) -> None:
    """Pipecat usage metrics into the call's running totals (calls.Call.usage)."""
    from pipecat.metrics.metrics import LLMUsageMetricsData, STTUsageMetricsData, TTSUsageMetricsData

    for d in data or []:
        if isinstance(d, LLMUsageMetricsData) and "llm" in usage:
            u, v = usage["llm"], d.value
            u["input"] += v.prompt_tokens or 0
            u["output"] += v.completion_tokens or 0
            u["cacheRead"] += v.cache_read_input_tokens or 0
            u["cacheWrite"] += v.cache_creation_input_tokens or 0
            u["requests"] += 1
        elif isinstance(d, STTUsageMetricsData) and "stt" in usage:
            usage["stt"]["seconds"] += float(getattr(d.value, "audio_seconds", 0) or 0)
        elif isinstance(d, TTSUsageMetricsData) and "tts" in usage:
            usage["tts"]["chars"] += int(d.value or 0)


def greeting_answers(rt: CallRuntime, said: str) -> bool:
    """Whether the greeting is the reply to all they have said so far, so the model owes none (Greeting.answers). One that
    asks them nothing leaves the next word to the model."""
    return "?" in rt.session.greeting and rt.greeting.answers(said, time.monotonic())


def went_on(rt: CallRuntime, said: str, now: float) -> None:
    """They have said something since the agent ended the call, which doesn't end on it: they get their answer, and the
    model ends it again (tools.ENDS_NOTE). An "ok, bye" only answers its goodbye, unless they had been silent before it.
    An end that wasn't the agent's stands."""
    end = rt.end
    if end is None or not end.talked_over or end.reason not in ("tool_end", "silence", "work_slow") or rt.went_on >= MAX_WENT_ON:
        return
    if rt.stopping or now >= end.deadline or rt.call.outcome is not None:  # over, hung up here meanwhile, or failed
        return
    if end.reason in ("tool_end", "work_slow") and says_bye(said):
        end.at = now  # "Okay ... one question": time to go on
        return
    rt.end = None
    rt.went_on += 1
    rt.turn.ending = False


async def greeted(rt: CallRuntime, now: float) -> None:
    """The greeting is over once the line is quiet and its end is known: it is whole, and the recording starts, or it broke
    off. Until then it may go on: the bot "stops" as well when they speak in a pause of it."""
    g = rt.greeting
    if rt.left or g.started_at is None or g.finished_at is not None or rt.turn.bot_speaking or not (g.whole or g.broken):
        return
    g.finished_at = now
    if g.broken:
        log.warning("greeting broke off", callId=rt.call.call_id)
        rt.introduce = True
    ask_after_empty_turns(rt)
    if rt.gate.on_bot_stopped(now, interrupted=g.broken) and rt.audiobuffer is not None:
        await rt.audiobuffer.start_recording()


def ask_after_empty_turns(rt: CallRuntime) -> None:
    """From here a turn nothing was transcribed in may have cut the model's reply off, and Pipecat has it ask them to repeat
    it. That is so once a reply is owed or the greeting is over: a cough over the greeting alone cuts nothing off."""
    from pipecat.turns.empty_user_turn import EmptyUserTurnConfig

    if rt.turn_params is not None and rt.turn_params.empty_user_turn is None:
        rt.turn_params.empty_user_turn = EmptyUserTurnConfig()


def flush_bot_text(rt: CallRuntime) -> None:
    if rt.bot_text:
        reacted = rt.greeting.reactions.written() if rt.greeting.reactions else ""
        text = " ".join(t.strip() for t in (reacted, *rt.bot_text) if t.strip())
        rt.bot_text.clear()
        rt.transcript.add("agent", text, now=rt.bot_since, interrupted=rt.cut_in, fixed=rt.fixed)
        log.debug("agent said", callId=rt.call.call_id, text=text)
    rt.cut_in, rt.fixed, rt.bot_since = False, False, None


def drop_unheard(rt: CallRuntime) -> None:
    """They have hung up: a line that hadn't begun to sound was heard by nobody, and answers nothing."""
    if not rt.turn.bot_speaking:
        rt.bot_text.clear()


def on_audio(rt: CallRuntime, pcm: bytes, sample_rate: int, now: float) -> None:
    """Beep detection over ~150 ms windows, only while the voicemail window is open."""
    if not rt.voicemail.open:
        return
    rt.audio_rate = sample_rate
    rt.audio_window.extend(pcm)
    window_bytes = int(sample_rate * 0.15) * 2
    while len(rt.audio_window) >= window_bytes:
        chunk = np.frombuffer(bytes(rt.audio_window[:window_bytes]), dtype=np.int16)
        del rt.audio_window[:window_bytes]
        rt.voicemail.on_audio(is_beep(chunk, sample_rate), now)


async def on_voicemail(rt: CallRuntime) -> None:
    """Any machine verdict (beep, monologue, phrase) ends the call as `voicemail`, once."""
    if rt.call.outcome is not None or rt.failed:
        return
    rt.call.outcome = Outcome.VOICEMAIL
    log.info("voicemail detected", callId=rt.call.call_id, reason=rt.voicemail.reason)
    rt.note("voicemail", reason=rt.voicemail.reason)
    # Leave no message: drop whatever is playing and close now.
    rt.request_end("voicemail", grace_s=0.0)


async def apply_action(rt: CallRuntime, action: Action) -> None:
    lang = rt.session.language
    if action == Action.CHECK_IN:
        rt.note("silence", step="check_in", afterS=rt.turn.silence_s)
        await rt.nudge(CHECK_IN_NOTE)
    elif action == Action.GOODBYE:
        rt.note("silence", step="goodbye", afterS=rt.turn.silence_s)
        await rt.nudge(GOODBYE_WHATSAPP_NOTE if rt.session.extra("consentWhatsApp") else GOODBYE_NOTE)
        rt.request_end("silence", grace_s=12.0)
    elif action == Action.FILLER:
        rt.note("dead_air", step="filler")
        await rt.filler(phrases.filler(lang, rt.fillers, rt.session.extra("fillers")))
        rt.fillers += 1
    elif action == Action.APOLOGY_END:
        rt.note("dead_air", step="no_reply")
        await rt.fail("no_reply")


def post_trace(rt: CallRuntime) -> None:
    """Sends what's new for the call log: finished turns, then silences and errors."""
    if rt.transcript.due():
        turns = rt.transcript.take()
        asyncio.ensure_future(rt.deps.post_event("transcript", {"turns": turns}))
    if rt.activity:
        items, rt.activity = rt.activity, []
        asyncio.ensure_future(rt.deps.post_event("activity", {"items": items}))


def mark_ending(rt: CallRuntime, reason: str) -> None:
    """Records who hung up when the call is ended from our side."""
    rt.stopping = True
    call = rt.call
    if call.hangup_by is not None:
        return
    if rt.failed:
        call.hangup_by, call.end_reason = "system", call.error_reason or reason
    else:
        side = "agent" if reason in AGENT_ENDS else "operator" if reason == "hangup" else "system"
        call.hangup_by, call.end_reason = side, reason


async def flush_results(rt: CallRuntime, now: float) -> None:
    """Background tool results go in as a developer note when nobody is speaking and no reply or tool is pending; after
    RESULT_MAX_WAIT_S they go in anyway unless the caller is talking."""
    if not rt.results:
        return
    t = rt.turn
    quiet = not t.bot_speaking and t.tools_in_flight == 0 and t.awaiting_reply_since is None
    if t.user_speaking or (not quiet and now - rt.results[0][2] < RESULT_MAX_WAIT_S):
        return
    items, rt.results = rt.results, []
    for tool, _, _ in items:
        rt.note("tool_result", tool=tool)
    await rt.nudge(BACKGROUND_RESULT_NOTE + "\n" + "\n".join(text for _, text, _ in items))


async def work_step(rt: CallRuntime, now: float) -> None:
    """The changes they asked for (work.py): the model reads where they stand whenever that moves on, and while one is made a
    line on it fills the quiet, straight to the voice and into the context."""
    from pipecat.frames.frames import LLMMessagesAppendFrame

    w, t = rt.work, rt.turn
    if w.changed:
        w.changed = False
        if not (rt.stopping or rt.left or rt.live is not None):  # a note to Live would be answered
            await rt.queue(LLMMessagesAppendFrame(messages=[{"role": "developer", "content": w.note()}], run_llm=False))
    busy = t.user_speaking or t.bot_speaking or t.tools_in_flight or t.filler_pending or t.awaiting_reply_since is not None
    busy = busy or rt.unsaid or not rt.worded or rt.asking or rt.mute or bool(rt.results) or rt.watch.words_owed(now)
    busy = busy or (rt.live is not None and rt.live.responding)
    say = None if busy else w.tick(now, now - t.last_activity)
    t.on_work(w.open and not w.handed_over, now)
    if say is None:
        return
    rt.note("work", step=say.kind)
    if say.nudge:
        await rt.nudge(say.text)  # a failure, told in the model's words
    else:
        t.on_filler_queued()
        await rt.speak(say.text, True, direct=True)
    if say.end:
        rt.request_end("work_slow", 30.0, 4.0)


async def introduce(rt: CallRuntime, now: float) -> None:
    """After a greeting that broke off the model says who is calling, once, unless the rest of it or a reply is on its way."""
    t = rt.turn
    if t.user_speaking:
        return
    if t.bot_speaking or t.tools_in_flight or t.awaiting_reply_since is not None or rt.replied:
        rt.introduce = False
    elif now - t.last_activity >= INTRODUCE_AFTER_S:
        rt.introduce = False
        await rt.nudge(BROKEN_NOTE)


async def ask_again(rt: CallRuntime, now: float) -> None:
    """The model's run brought no words and no tool, as happens after a tool's result. When the person waits for an answer it is
    asked for the line again: left alone, the silence would end the call."""
    rt.mute = False
    owed = rt.turn.awaiting_reply_since is not None or rt.told
    if not owed or rt.turn.user_speaking or rt.turn.tools_in_flight or rt.mutes >= MAX_EMPTY_REPLIES:
        return
    rt.mutes += 1
    rt.note("empty_reply")
    rt.turn.awaiting_reply_since = now
    await rt.nudge(EMPTY_REPLY_NOTE)


async def tick(rt: CallRuntime, now: float) -> bool:
    """One ticker step. Returns True when the pipeline should stop now."""
    post_trace(rt)
    if rt.left:
        return False
    if rt.voicemail.open:
        rt.voicemail.tick(now)
    if rt.voicemail.verdict == Verdict.MACHINE:
        await on_voicemail(rt)
    if rt.end is not None:
        return rt.end.done(now, rt.turn.bot_speaking, rt.last_bot_stop, rt.watch.words_owed(now))
    if rt.greeting.lost(now):
        await rt.fail("tts_error", can_speak=False)  # whatever played next would pass for the recording notice
        return True
    failure = rt.watch.tick(now)
    if failure:
        await rt.fail(failure)
        return False
    if now - rt.started_at >= max(30, rt.session.maxDurationS):
        rt.note("max_duration", afterS=rt.session.maxDurationS)
        await rt.nudge(TIME_UP_NOTE)
        rt.request_end("max_duration", grace_s=12.0)
        return False
    if rt.greeting.to_come:
        return False
    await greeted(rt, now)
    if rt.introduce:
        await introduce(rt, now)
        return False
    if rt.mute:
        await ask_again(rt, now)
    await flush_results(rt, now)
    await work_step(rt, now)
    action = rt.turn.tick(now)
    if action is not None:
        await apply_action(rt, action)
    return False


async def last_words(rt: CallRuntime) -> None:
    """They hung up on what they were saying, "don't call me again" perhaps. Some silence behind it ends the sentence for the
    VAD and the speech-to-text, and it still gets into the transcript, where the controller looks for that."""
    from pipecat.frames.frames import InputAudioRawFrame

    if rt.stopping or not rt.watch.words_owed(time.monotonic()):
        return
    rt.left = True
    quiet = bytes(2 * int(rt.audio_rate * (rt.deps.settings.turn_silence_s + 0.3)))
    await rt.queue(InputAudioRawFrame(audio=quiet, sample_rate=rt.audio_rate, num_channels=1))
    until = time.monotonic() + LAST_WORDS_S
    while rt.watch.words_owed(time.monotonic()) and time.monotonic() < until:
        await asyncio.sleep(0.05)
    await asyncio.sleep(SECOND_PART_S)


@dataclass
class Built:
    worker: Any
    audiobuffer: Any
    recorder: CallRecorder
    llm: Any


def heard_lately(rt: CallRuntime) -> str:
    """The caller's last turns, with Live the one still being said, for a tool call: the controller checks what a tool
    says they said against them, and the transcript reaches it only in batches."""
    turns = [t["text"] for t in rt.transcript.turns if t["role"] == "user"][-HEARD_TURNS:]
    still = str(getattr(rt.live, "user_text", "") or "").strip() if rt.live is not None else ""
    if still:
        turns.append(respell(still))
    return " | ".join(turns)[-HEARD_MAX:]


def build_dispatcher(rt: CallRuntime, speak: Any, filler: Any) -> ToolDispatcher:
    """The call's tool dispatcher; `speak` says a tool's `say`, `filler` covers a slow tool."""
    s, session = rt.deps.settings, rt.session
    return ToolDispatcher(
        call_id=rt.call.call_id,
        backend=rt.deps.controller,
        speak=speak,
        filler=filler,
        end_call=rt.end_after_speech,
        language=session.language,
        filler_after_s=s.filler_after_s,
        timeout_s=s.tool_timeout_s,
        filler_override=session.extra("fillers"),
        meta=tool_meta(session.tools),
        max_per_turn=max_tool_calls(session.extra("maxToolCallsPerTurn")),
        on_started=lambda: rt.turn.on_tool_started(time.monotonic()),
        on_finished=lambda: rt.turn.on_tool_finished(time.monotonic()),
        on_failed=lambda tool, reason: rt.note("tool_failed", tool=tool, reason=reason),
        on_note=lambda kind, tool, step, detail: rt.note(kind, tool=tool, step=step, detail=detail),
        on_news=rt.news,
        heard=lambda: heard_lately(rt),
    )


def call_tts(cfg: VoiceConfig, s: Any, session: Session) -> tuple[Any, str, dict[str, Any]]:
    """The text-to-speech service this call speaks with, the engine it is, and its usage row."""
    opts = speech_opts(session.extra("speech"), "tts")
    code = str(opts.get("language") or session.language)
    tts, engine = build_tts(cfg, s, pipecat_language(code), code, session.persona.voiceId, opts)
    tts.unspoken = tuple(n for t in session.tools if (n := str(t["name"])) != n.lower() or "_" in n)  # "order" is a word, too
    return tts, engine, {"provider": engine, "model": tts._settings.model if engine == "sarvam" else "*", "chars": 0}


def turn_models(s: Any) -> tuple[Any, Any]:
    """One call's (Silero VAD, Smart Turn): each loads its own ONNX session."""
    from pipecat.audio.turn.smart_turn.base_smart_turn import SmartTurnParams
    from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
    from pipecat.audio.vad.vad_analyzer import VADParams

    from .speech_services import CallVAD

    vad = CallVAD(params=VADParams(start_secs=s.vad_start_s, stop_secs=s.turn_silence_s))
    return vad, LocalSmartTurnAnalyzerV3(params=SmartTurnParams(stop_secs=s.turn_max_wait_s))


async def open_with_greeting(rt: CallRuntime, tts: Any, engine: str, hold: Any) -> None:
    """The call's first words, once it is their turn: the audio made while the phone rang, else spoken live."""
    from .speech_services import wait_connected

    if not await rt.greeting.my_turn():
        return
    audio = await rt.greeting.take_audio(engine, rt.deps.settings.greeting_grace_s)
    # Pipecat gives a line up 3 s after it was queued, connected or not.
    if audio is None and not await wait_connected(tts, CONNECT_WAIT_S):
        rt.greeting.connect_s = CONNECT_WAIT_S
    if rt.greeting.over:
        return
    rt.greeting.source, rt.greeting.whole = "live" if audio is None else "ready", audio is not None
    if audio is not None:
        tts.set_ready(audio)
    # The greeting carries the recording notice: it plays in full (not interruptible) before recording starts.
    rt.gate.queue_notice()
    rt.greeting.queued_at = time.monotonic()
    await rt.speak(rt.session.greeting, False, False, direct=True)
    if await rt.greeting.under_way():  # behind a greeting without any sound, a reply would pass for the notice
        await hold.release()


def build_pipeline(websocket: Any, rt: CallRuntime, serializer: Any) -> Built:
    """Wires one call's services, pipeline, worker and event handlers (nothing connects until it runs)."""
    from pipecat.frames.frames import ErrorFrame, FunctionCallResultProperties
    from pipecat.pipeline.pipeline import Pipeline
    from pipecat.pipeline.worker import PipelineParams, PipelineWorker
    from pipecat.processors.aggregators.llm_response_universal import (
        LLMContextAggregatorPair,
        LLMUserAggregatorParams,
    )
    from pipecat.processors.audio.audio_buffer_processor import AudioBufferProcessor
    from pipecat.services.llm_service import FunctionCallParams
    from pipecat.services.stt_service import STTService
    from pipecat.services.tts_service import TTSService
    from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport
    from pipecat.turns.user_start.transcription_user_turn_start_strategy import TranscriptionUserTurnStartStrategy
    from pipecat.turns.user_start.vad_user_turn_start_strategy import VADUserTurnStartStrategy
    from pipecat.turns.user_turn_strategies import UserTurnStrategies

    from .speech_services import ReplyHold
    from .turn_taking import CallTurnStop

    s = rt.deps.settings
    cfg = rt.cfg
    session = rt.session
    call = rt.call
    lang = pipecat_language(session.language)

    transport = FastAPIWebsocketTransport(
        websocket=websocket,
        params=FastAPIWebsocketParams(
            audio_in_enabled=True, audio_out_enabled=True, add_wav_header=False,
            serializer=rt.greeting.reactions.finished(serializer) if rt.greeting.reactions else serializer,
        ),
    )
    # A workflow call's Speech-to-text / Text-to-speech nodes and AI Agent override the settings for this call only.
    speech = session.extra("speech")
    stt_opts, tts_opts = speech_opts(speech, "stt"), speech_opts(speech, "tts")
    stt, stt_engine = build_stt(cfg, s, pipecat_language(str(stt_opts["language"])) if "language" in stt_opts else lang, stt_opts)
    tts, tts_engine, tts_row = call_tts(cfg, s, session)
    llm = call_llm(cfg, s, session, rt.greeting.models.pop("llm", None) or build_llm_client(cfg))
    llm.opening, llm.reminder = lambda: opening(rt), lambda: reminder(rt)
    llm_model = llm._settings.model
    log.info(
        "speech engines", callId=call.call_id, stt=stt_engine, tts=tts_engine, llm=llm_model,
        sttWanted=chosen_engine(stt_opts, cfg.stt_provider), ttsWanted=chosen_engine(tts_opts, cfg.tts_provider),
    )
    ahead = call.usage  # spent while the phone rang, on the greeting and on reading the prompt
    tts_row["chars"] = ahead.get("tts", {}).get("chars", 0)
    call.usage = {
        **{k: v for k, v in ahead.items() if k == "live"},
        "llm": ahead.get("llm") or usage_row(llm_model),
        "stt": {"provider": stt_engine, "model": stt_model(cfg, s, stt_opts) if stt_engine == "sarvam" else "azure-speech-stt", "seconds": 0.0},
        "tts": tts_row,
    }
    context = call_context(session)
    vad, smart_turn = rt.greeting.models.pop("pipeline", None) or turn_models(s)
    vad.on_window = rt.greeting.heard
    rt.turn_params = LLMUserAggregatorParams(
        vad_analyzer=vad,
        user_turn_strategies=UserTurnStrategies(
            start=[VADUserTurnStartStrategy(), TranscriptionUserTurnStartStrategy()],
            stop=[CallTurnStop(turn_analyzer=smart_turn)],
        ),
        empty_user_turn=None,  # until ask_after_empty_turns
    )
    aggregators = LLMContextAggregatorPair(context, user_params=rt.turn_params)
    recorder = CallRecorder(gate=rt.gate, sample_rate=8000)
    audiobuffer = AudioBufferProcessor(num_channels=1, buffer_size=256 * 1024)
    rt.audiobuffer = audiobuffer

    @audiobuffer.event_handler("on_audio_data")
    async def _on_audio(_buf: Any, audio: bytes, sample_rate: int, num_channels: int) -> None:
        recorder.add(audio, sample_rate, num_channels)

    rt.llm, rt.tts, rt.line = llm, tts, transport.output()
    tts.on_broken_off = rt.greeting.voice_broke
    meta = tool_meta(session.tools)
    dispatcher = build_dispatcher(rt, lambda text, ctx: rt.speak(text, ctx), rt.filler)

    async def on_tool(params: FunctionCallParams) -> None:
        call_id = getattr(params, "tool_call_id", None)
        calls = llm.round
        waited = any(name not in meta or not meta[name].quiet for name in calls.names)  # its result decides on a second reply
        outcome = await dispatcher.dispatch(
            params.function_name, dict(params.arguments or {}), call_id if isinstance(call_id, str) else None,
            bool(calls.words) or waited, going(calls.words, session.language),
        )
        rt.told = calls.settled(outcome.run_llm)
        await params.result_callback(outcome.result, properties=FunctionCallResultProperties(run_llm=rt.told))

    llm.register_function(None, on_tool)
    # A tool node may opt out of barge-in cancelling it; Pipecat then runs it async and injects the result later.
    for name, m in meta.items():
        if m.cancel_on_interrupt is False:
            llm.register_function(name, on_tool, cancel_on_interruption=False)
    rt.dispatcher = dispatcher

    hold = ReplyHold(lambda said: greeting_answers(rt, said), lambda context, turn: drop_quiet_run(rt, context, turn))
    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            aggregators.user(),
            hold,
            llm,
            tts,
            transport.output(),
            audiobuffer,
            aggregators.assistant(),
        ]
    )
    worker = PipelineWorker(
        pipeline,
        params=PipelineParams(audio_in_sample_rate=16000, audio_out_sample_rate=8000, enable_metrics=True, enable_usage_metrics=True),
        observers=[CallObserver.build(rt)],
        idle_timeout_secs=None,
    )
    rt.worker = worker

    @worker.event_handler("on_pipeline_error")
    async def _on_error(_w: Any, frame: ErrorFrame) -> None:
        proc = getattr(frame, "processor", None)
        usable = getattr(proc, "is_usable", True) if proc is not None else True
        fatal = bool(getattr(frame, "fatal", False))
        kind = "tts" if isinstance(proc, TTSService) else "stt" if isinstance(proc, STTService) else "llm" if proc is llm else "pipeline"
        rt.note(f"{kind}_error", detail=mask_text(str(getattr(frame, "error", "") or ""))[:200] or None)
        if kind == "llm":
            # The SDK has already retried; this turn gets no reply, so don't leave the line silent.
            rt.watch.on_llm_error()
        elif usable and not fatal:
            log.warning("recoverable pipeline error", callId=call.call_id, processor=type(proc).__name__)
            if kind == "stt":
                rt.watch.on_stt_error()
            if rt.watch.failure is None:
                return
        await rt.fail(rt.watch.failure or f"{kind}_error", can_speak=kind != "tts")

    @llm.event_handler("on_completion_timeout")
    async def _on_llm_timeout(_llm: Any) -> None:
        rt.note("llm_timeout")
        rt.watch.on_llm_timeout()
        await rt.fail("llm_timeout")

    @transport.event_handler("on_client_connected")
    async def _on_connected(_t: Any, _ws: Any) -> None:
        now = time.monotonic()
        rt.turn.start(now)
        rt.voicemail.start(now)
        await open_with_greeting(rt, tts, tts_engine, hold)

    @transport.event_handler("on_client_disconnected")
    async def _on_disconnected(_t: Any, _ws: Any) -> None:
        if not rt.stopping and call.hangup_by is None:
            call.hangup_by, call.end_reason = "caller", rt.end.reason if rt.end else "remote_hangup"
        rt.greeting.stop()
        drop_unheard(rt)
        await last_words(rt)
        await worker.cancel(reason="remote_hangup")

    return Built(worker=worker, audiobuffer=audiobuffer, recorder=recorder, llm=llm)


async def run_pipeline(websocket: Any, rt: CallRuntime, serializer: Any) -> None:
    """Runs the call until it ends. Sets rt.call.transcript / metrics / recording_key; the caller emits the terminal event."""
    await rt.greeting.loaded()
    await drive(rt, build_pipeline(websocket, rt, serializer))


async def drive(rt: CallRuntime, built: Built, before_tick: Callable[[float], Awaitable[None]] | None = None) -> None:
    """Runs a built call with its ticker, then stores the transcript, timing and recording. `before_tick`: the engine's own step."""
    from pipecat.workers.runner import WorkerRunner

    worker, audiobuffer, call, s = built.worker, built.audiobuffer, rt.call, rt.deps.settings

    @worker.event_handler("on_pipeline_started")
    async def _on_started(_w: Any, _f: Any) -> None:
        rt.greeting.pipeline_at = time.monotonic()

    async def ticker() -> None:
        while not worker.has_finished():
            await asyncio.sleep(0.25)
            try:
                if before_tick is not None:
                    await before_tick(time.monotonic())
                stop = await tick(rt, time.monotonic())
            except Exception:  # noqa: BLE001
                log.exception("ticker failed", callId=call.call_id)
                stop = False
            if stop:
                reason = rt.end.reason if rt.end else "end"
                mark_ending(rt, reason)
                if rt.end is None or rt.end.deadline <= time.monotonic() or rt.failed:
                    # Voicemail, hangup, a stuck goodbye, or a failure (an EndFrame would queue behind a stuck LLM).
                    await worker.cancel(reason=reason)
                else:
                    await worker.end(reason=reason)  # the closing words have played: end cleanly
                return

    runner = WorkerRunner(handle_sigint=False)
    await runner.add_workers(worker)
    tick_task = asyncio.ensure_future(ticker())
    try:
        await runner.run()
    finally:
        tick_task.cancel()
        rt.greeting.log_timing()  # a call that ended before it
        rt.settle()
        try:
            await audiobuffer.stop_recording()
        except Exception:  # noqa: BLE001
            pass
        call.recording_key = await store_recording(
            built.recorder, call.call_id, s.s3_bucket, s.s3_key_prefix, rt.deps.uploader
        )
        if rt.activity:  # before the terminal event, which the caller sends next
            items, rt.activity = rt.activity, []
            await rt.deps.post_event("activity", {"items": items})


async def run_apology_only(websocket: Any, serializer: Any, cfg: VoiceConfig, settings: Any, language: str, text: str | None = None) -> None:
    """The session couldn't be fetched: say the apology (or `text`) with the default voice and hang up (no dead air)."""
    from pipecat.frames.frames import EndFrame, TTSSpeakFrame
    from pipecat.pipeline.pipeline import Pipeline
    from pipecat.workers.runner import WorkerRunner
    from pipecat.pipeline.worker import PipelineParams, PipelineWorker
    from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport

    from .speech_services import wait_connected

    transport = FastAPIWebsocketTransport(
        websocket=websocket,
        params=FastAPIWebsocketParams(audio_in_enabled=True, audio_out_enabled=True, serializer=serializer),
    )
    lang = pipecat_language(language)
    tts, _ = build_tts(cfg, settings, lang, language)
    worker = PipelineWorker(
        Pipeline([transport.input(), tts, transport.output()]),
        params=PipelineParams(audio_in_sample_rate=16000, audio_out_sample_rate=8000),
        idle_timeout_secs=None,
    )

    @transport.event_handler("on_client_connected")
    async def _go(_t: Any, _ws: Any) -> None:
        await wait_connected(tts, CONNECT_WAIT_S)
        await worker.queue_frames([TTSSpeakFrame(text=text or phrases.apology(language), append_to_context=False), EndFrame()])

    runner = WorkerRunner(handle_sigint=False)
    await runner.add_workers(worker)
    try:
        await asyncio.wait_for(runner.run(), timeout=20)
    except TimeoutError:
        await worker.cancel(reason="apology_timeout")


CALL_PATH_MODULES = (
    "pipecat.services.anthropic.llm",
    "pipecat.services.sarvam.stt",
    "pipecat.services.sarvam.tts",
    "pipecat.services.azure.stt",
    "pipecat.services.azure.tts",
    "pipecat.processors.aggregators.llm_response_universal",
    "pipecat.processors.audio.audio_buffer_processor",
    "pipecat.pipeline.worker",
    "pipecat.workers.runner",
    "pipecat.transports.websocket.fastapi",
    "pipecat.serializers.exotel",
    "pipecat.serializers.twilio",
    "pipecat.processors.audio.vad_processor",
    "voice_service.speech_services",
    "voice_service.turn_taking",
    "voice_service.live_engine",
)


def warmup() -> None:
    """Imports the call path and loads the Silero VAD and Smart Turn models once, so the first call after a start
    doesn't pay for it (seconds of imports, then the ONNX sessions). Raises if a model can't be loaded."""
    import importlib

    from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
    from pipecat.audio.vad.silero import SileroVADAnalyzer

    t0 = time.monotonic()
    for name in CALL_PATH_MODULES:
        importlib.import_module(name)
    vad = SileroVADAnalyzer()
    vad.set_sample_rate(16000)
    vad.voice_confidence(bytes(1024))
    turn = LocalSmartTurnAnalyzerV3()
    turn.set_sample_rate(16000)
    turn._predict_endpoint(np.zeros(16000, dtype=np.float32))
    log.info("models preloaded", seconds=round(time.monotonic() - t0, 2))
