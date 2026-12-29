"""The pipeline's own decisions, with a fake worker: no audio, no network."""

import asyncio
import time
from dataclasses import replace
from types import SimpleNamespace
from typing import Any

import pytest
from conftest import FakeController, make_session
from test_greeting import until

from voice_service import phrases, speech_services
from voice_service import pipeline as pl
from voice_service.calls import Call, Outcome
from voice_service.config import Settings
from voice_service.conversation import Action, TurnState
from voice_service.greeting import START_S, ReadyAudio
from voice_service.provider_config import merge
from voice_service.voicemail import VoicemailDetector


class FakeWorker:
    def __init__(self) -> None:
        self.frames: list[Any] = []

    async def queue_frames(self, frames: list[Any]) -> None:
        self.frames.extend(frames)


class FakeTTS:
    """Stands in for the TTS processor: what goes to it directly, bypassing the LLM."""

    def __init__(self) -> None:
        self.frames: list[Any] = []

    async def queue_frame(self, frame: Any) -> None:
        self.frames.append(frame)


def runtime(settings: Settings, **session: Any) -> pl.CallRuntime:
    posted: list[tuple[str, dict[str, Any]]] = []

    async def post_event(type_: str, data: dict[str, Any]) -> None:
        posted.append((type_, data))

    rt = pl.CallRuntime(
        call=Call(call_id="c1", to="+91", from_="", language="hi", provider="exotel"),
        session=make_session(**session),
        cfg=merge(None, settings),
        deps=pl.CallDeps(controller=FakeController(), settings=settings, uploader=None, post_event=post_event),  # type: ignore[arg-type]
        turn=TurnState(silence_s=14),
        voicemail=VoicemailDetector(window_s=8),
    )
    rt.worker = FakeWorker()
    rt.posted = posted  # type: ignore[attr-defined]
    return rt


async def seen(rt: pl.CallRuntime, *frames: Any, first: bool = True, source: Any = None) -> None:
    """The call's observer sees these go by: for the `first` time, or as the transport hands them on."""
    observer = pl.CallObserver.build(rt)
    for f in frames:
        await observer.on_push_frame(SimpleNamespace(frame=f, first_push=first, source=source))


def test_end_request_waits_for_the_closing_words() -> None:
    e = pl.EndRequest(at=10, deadline=25, reason="tool_end", expect_speech_s=4)
    assert not e.done(11, bot_speaking=False, last_bot_stop=0)  # the say hasn't started yet
    e.spoke = True
    assert not e.done(12, bot_speaking=True, last_bot_stop=0)
    assert not e.done(13.5, bot_speaking=False, last_bot_stop=13.0)
    assert e.done(13.9, bot_speaking=False, last_bot_stop=13.0)
    silent = pl.EndRequest(at=10, deadline=25, reason="tool_end", expect_speech_s=0.5)
    assert silent.done(10.6, bot_speaking=False, last_bot_stop=0)  # no say: hang up promptly
    assert pl.EndRequest(at=10, deadline=10, reason="voicemail").done(10, bot_speaking=True, last_bot_stop=0)


def test_an_end_asked_for_in_the_middle_of_a_line_waits_for_the_closing_words_behind_it() -> None:
    e = pl.EndRequest(at=10, deadline=40, reason="tool_end", expect_speech_s=4)
    assert not e.done(17, bot_speaking=True, last_bot_stop=0)
    assert not e.done(17.2, bot_speaking=False, last_bot_stop=17.1)
    assert e.done(21.2, bot_speaking=False, last_bot_stop=17.1)  # they never came


def test_a_call_does_not_end_over_what_they_are_saying() -> None:
    e = pl.EndRequest(at=10, deadline=40, reason="tool_end", expect_speech_s=0.5)
    assert not e.done(19.9, bot_speaking=False, last_bot_stop=0, hearing=True)
    assert e.done(20, bot_speaking=False, last_bot_stop=0, hearing=True)  # a radio, by now
    assert e.done(11, bot_speaking=False, last_bot_stop=0)
    assert pl.EndRequest(at=10, deadline=10, reason="hangup").done(10, bot_speaking=False, last_bot_stop=0, hearing=True)


async def say_something(rt: pl.CallRuntime, words: str | None = "One question.") -> None:
    """They speak; None: nothing that can be transcribed."""
    from pipecat.frames.frames import TranscriptionFrame, VADUserStartedSpeakingFrame, VADUserStoppedSpeakingFrame

    await seen(rt, VADUserStartedSpeakingFrame(), VADUserStoppedSpeakingFrame())
    if words is not None:
        await seen(rt, TranscriptionFrame(words, "", ""))


@pytest.mark.parametrize(
    ("reason", "goes_on"), [("tool_end", True), ("silence", True), ("redial", False), ("max_duration", False)]
)
async def test_words_over_the_goodbye_call_off_an_end_of_the_agents_own(settings: Settings, reason: str, goes_on: bool) -> None:
    rt = runtime(settings)
    rt.request_end(reason, expect_speech_s=0.5)
    await say_something(rt, None)
    assert await pl.tick(rt, time.monotonic() + 2) is False  # not before it is known what they said
    await say_something(rt)
    assert (rt.end is None) is goes_on and rt.turn.ending is not goes_on


async def test_what_does_not_call_an_end_off(settings: Settings) -> None:
    from pipecat.frames.frames import TranscriptionFrame

    rt = runtime(settings)
    rt.request_end("tool_end")
    await seen(rt, TranscriptionFrame("Bye.", "", ""))  # said before it
    assert rt.end is not None
    await say_something(rt, None)  # a cough
    assert rt.end is not None and await pl.tick(rt, time.monotonic() + 7) is True
    await say_something(rt, "Okay, thank you, bye.")  # the answer to the goodbye
    assert rt.end is not None and await pl.tick(rt, time.monotonic() + 7) is True
    rt.request_end("hangup", grace_s=0.0)  # somebody here hangs up meanwhile
    await say_something(rt)
    assert rt.end is not None and await pl.tick(rt, time.monotonic()) is True
    rt = runtime(settings)
    rt.request_end("tool_end")
    await rt.fail("llm_error")
    await say_something(rt)
    assert rt.end is not None  # nobody could answer them


async def test_after_an_okay_they_have_time_to_go_on(settings: Settings) -> None:
    rt = runtime(settings)
    rt.request_end("tool_end")
    rt.end.spoke, rt.end.at = True, rt.end.at - 5  # type: ignore[union-attr]
    await say_something(rt, "Okay.")
    assert await pl.tick(rt, time.monotonic() + 0.5) is False
    await say_something(rt)
    assert rt.end is None


async def test_after_a_goodbye_for_silence_an_okay_shows_they_are_there(settings: Settings) -> None:
    rt = runtime(settings)
    rt.request_end("silence")
    await say_something(rt, "Okay.")
    assert rt.end is None


async def test_a_radio_does_not_keep_a_call_open(settings: Settings) -> None:
    rt = runtime(settings)
    for n in range(pl.MAX_WENT_ON + 1):
        rt.request_end("tool_end")
        await say_something(rt)
        assert (rt.end is None) is (n < pl.MAX_WENT_ON)


async def test_a_hang_up_waits_for_the_words_they_were_saying(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    from pipecat.frames.frames import TTSTextFrame

    rt = runtime(settings)
    await pl.last_words(rt)
    assert rt.worker.frames == [] and not rt.left  # they had finished: nothing to wait for
    rt.watch.on_speech_started(1.0)
    waiting = asyncio.ensure_future(pl.last_words(rt))
    await until(lambda: rt.worker.frames)
    quiet = rt.worker.frames[0]
    assert not any(quiet.audio) and len(quiet.audio) / 2 / quiet.sample_rate > settings.turn_silence_s  # ends the sentence for the VAD
    rt.watch.failure = "stt_timeout"
    await rt.fail("stt_error")
    assert await pl.tick(rt, time.monotonic()) is False and not rt.failed  # nobody is left to apologise to
    await seen(rt, TTSTextFrame(text="Sorry, I will not.", text_type="sentence"))
    assert rt.bot_text == []  # nor to hear this
    assert not waiting.done()
    rt.watch.on_speech_stopped(2.0)
    rt.watch.on_transcript()
    await asyncio.wait_for(waiting, pl.LAST_WORDS_S / 2)
    monkeypatch.setattr(pl, "LAST_WORDS_S", 0.1)
    rt.watch.on_speech_started(3.0)  # a cough
    await asyncio.wait_for(pl.last_words(rt), 1.0)


async def test_the_last_words_of_a_call_that_failed_count_too(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pl, "LAST_WORDS_S", 0.1)
    rt = runtime(settings)
    await rt.fail("tts_error", can_speak=False)
    rt.watch.on_speech_started(1.0)
    await pl.last_words(rt)
    assert rt.left and rt.worker.frames  # the silence that ends their sentence


async def test_a_line_they_hang_up_before_was_not_said(settings: Settings) -> None:
    from pipecat.frames.frames import BotStartedSpeakingFrame, TTSTextFrame

    rt = runtime(settings)
    await seen(rt, TTSTextFrame(text="It is free.", text_type="sentence"))  # Sarvam's text comes before its audio
    pl.drop_unheard(rt)
    assert rt.bot_text == []
    await seen(rt, BotStartedSpeakingFrame(), TTSTextFrame(text="It is free.", text_type="sentence"))
    pl.drop_unheard(rt)
    assert rt.bot_text == ["It is free."]


async def test_only_our_own_lines_are_marked_as_no_reply(settings: Settings) -> None:
    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame, TTSTextFrame

    rt = runtime(settings)

    async def line(*parts: tuple[str, bool]) -> None:
        await seen(rt, BotStartedSpeakingFrame())
        for text, in_context in parts:
            f = TTSTextFrame(text=text, text_type="sentence")
            f.append_to_context = in_context
            await seen(rt, f)
        await seen(rt, BotStoppedSpeakingFrame())

    rt.greeting.whole = True
    rt.gate.queue_notice()
    await line(("Is this Kumar Stores?", False))
    await line(("One moment.", False))
    await line(("One moment.", False), ("It is free.", True))
    await line(("It is free.", True))
    await rt.fail("llm_error")
    await line(("Sorry, something went wrong.", False))
    assert [t.get("fixed", False) for t in rt.transcript.turns] == [False, True, False, False, True]


async def test_voicemail_ends_immediately_without_a_message(settings: Settings) -> None:
    rt = runtime(settings)
    rt.voicemail.start(0)
    rt.voicemail.on_transcript("Please leave a message after the beep", 2)
    await pl.on_voicemail(rt)
    assert rt.call.outcome == Outcome.VOICEMAIL and rt.end is not None and rt.end.reason == "voicemail"
    assert await pl.tick(rt, rt.end.at) is True
    assert rt.worker.frames == []  # nothing was said


async def test_an_answer_without_words_is_asked_for_again(settings: Settings) -> None:
    from pipecat.frames.frames import LLMFullResponseEndFrame, LLMFullResponseStartFrame, LLMTextFrame

    rt = runtime(settings)
    rt.llm, rt.tts = object(), FakeTTS()
    rt.greeting.finished_at = 0.0
    now = time.monotonic()
    notes: list[str] = []
    rt.note = lambda kind, **_: notes.append(kind)  # type: ignore[method-assign]

    async def run(*words: str) -> None:
        await seen(rt, LLMFullResponseStartFrame(), *(LLMTextFrame(text=w) for w in words), LLMFullResponseEndFrame(), source=rt.llm)

    async def asked() -> int:
        await pl.tick(rt, now)
        return sum(getattr(f, "messages", [{}])[0].get("content") == pl.EMPTY_REPLY_NOTE for f in rt.worker.frames)

    await run(" ")
    assert await asked() == 0  # nobody waits for an answer
    rt.turn.awaiting_reply_since = now - 5
    await run()
    assert await asked() == 1 and rt.turn.awaiting_reply_since == now
    await run()
    await run()
    assert await asked() == 2
    await run()
    assert await asked() == 2  # twice in a row at most: now the silence decides
    await run("It is on its way.")
    rt.turn.awaiting_reply_since, rt.told = None, True  # the line was said, and a tool's result came after it
    await run()
    assert await asked() == 3
    assert notes.count("empty_reply") == 3


async def test_a_reply_they_cut_off_is_not_an_empty_one(settings: Settings) -> None:
    from pipecat.frames.frames import LLMFullResponseEndFrame, LLMFullResponseStartFrame, UserStartedSpeakingFrame

    rt = runtime(settings)
    rt.llm = object()
    rt.greeting.finished_at = 0.0
    rt.turn.awaiting_reply_since = time.monotonic()
    await seen(rt, LLMFullResponseStartFrame(), source=rt.llm)
    await seen(rt, UserStartedSpeakingFrame())
    await seen(rt, LLMFullResponseEndFrame(), source=rt.llm)
    assert rt.mute is False


async def test_filler_and_check_in_actions(settings: Settings) -> None:
    from pipecat.frames.frames import LLMMessagesAppendFrame, TTSSpeakFrame

    rt = runtime(settings, language="ta")
    rt.tts = FakeTTS()
    await pl.apply_action(rt, Action.FILLER)
    # Straight to TTS (a stuck LLM can't hold it), and marked so its audio doesn't count as the reply.
    f = rt.tts.frames[-1]
    assert isinstance(f, TTSSpeakFrame) and f.text == phrases.FILLERS["ta"][0] and f.append_to_context is False
    assert rt.turn.filler_pending and rt.worker.frames == []
    await pl.apply_action(rt, Action.CHECK_IN)
    m = rt.worker.frames[-1]
    assert isinstance(m, LLMMessagesAppendFrame) and m.run_llm and m.messages[0]["role"] == "developer"
    await pl.apply_action(rt, Action.GOODBYE)
    assert rt.end is not None and rt.end.reason == "silence"


@pytest.mark.parametrize("consent", [False, True])
async def test_the_goodbye_to_someone_silent_promises_whatsapp_only_with_consent(settings: Settings, consent: bool) -> None:
    rt = runtime(settings, consentWhatsApp=consent)
    await pl.apply_action(rt, Action.GOODBYE)
    assert ("WhatsApp" in rt.worker.frames[-1].messages[0]["content"]) is consent


async def test_a_closing_line_is_heard_to_its_end(settings: Settings) -> None:
    rt = runtime(settings)
    await rt.end_after_speech(None, spoke=True)
    assert rt.end is not None and not rt.end.done(rt.end.at + 20, bot_speaking=True, last_bot_stop=0)
    rt = runtime(settings)
    await rt.end_after_speech(None, spoke=False)
    assert rt.end is not None and rt.end.done(rt.end.at + 0.6, bot_speaking=False, last_bot_stop=0)  # nothing to wait for


@pytest.mark.parametrize(
    ("since", "waits"), [("nothing", True), ("a filler", True), ("it was said", False), ("they cut in", False)]
)
async def test_the_models_own_goodbye_is_waited_for(settings: Settings, since: str, waits: bool) -> None:
    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame, InterruptionFrame, LLMTextFrame

    rt = runtime(settings)
    rt.llm = object()
    await seen(rt, LLMTextFrame("Thank you, bye!"), source=rt.llm)
    if since == "a filler":
        rt.turn.on_filler_queued()
    if since in ("a filler", "it was said"):
        await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame())
    if since == "they cut in":
        await seen(rt, InterruptionFrame())
    await rt.end_after_speech(None, spoke=False)  # endCall says nothing itself
    assert rt.end is not None and rt.end.done(rt.end.at + 0.6, bot_speaking=False, last_bot_stop=0) is not waits


async def test_failure_apologises_in_language_then_ends(settings: Settings) -> None:
    from pipecat.frames.frames import TTSSpeakFrame

    rt = runtime(settings, language="hi")
    rt.tts = FakeTTS()
    await rt.fail("llm_error")
    f = rt.tts.frames[-1]
    # No WhatsApp promise without consent; straight to TTS, not behind the LLM.
    assert isinstance(f, TTSSpeakFrame) and f.text == phrases.APOLOGIES["hi"] and "WhatsApp" not in f.text
    assert f.interruptible is False and rt.worker.frames == []
    assert rt.call.outcome == Outcome.ERROR and rt.call.error_reason == "llm_error" and rt.end is not None
    await rt.fail("again")  # once only
    assert len(rt.tts.frames) == 1


async def test_the_apology_promises_whatsapp_only_with_consent(settings: Settings) -> None:
    rt = runtime(settings, language="en", consentWhatsApp=True)
    await rt.fail("stt_error")
    assert "WhatsApp" in rt.worker.frames[-1].text
    rt = runtime(settings, language="en", apology="Sorry, we'll call back.")
    await rt.fail("stt_error")
    assert rt.worker.frames[-1].text == "Sorry, we'll call back."


async def test_a_provider_failure_from_the_watch_apologises_and_ends(settings: Settings) -> None:
    rt = runtime(settings, language="en")
    rt.turn.start(rt.started_at)
    rt.watch.on_llm_started(rt.started_at)
    assert await pl.tick(rt, rt.started_at + 1) is False and not rt.failed
    # Just past the limit: started_at + 8 - started_at can round to 7.999... for some clock values.
    assert await pl.tick(rt, rt.started_at + rt.watch.llm_first_token_s + 0.01) is False
    assert rt.failed and rt.call.error_reason == "llm_timeout" and rt.end is not None
    assert rt.worker.frames[-1].text == phrases.APOLOGIES["en"]


async def test_a_beep_verdict_ends_the_call_as_voicemail_once(settings: Settings) -> None:
    rt = runtime(settings)
    rt.voicemail.start(0)
    rt.voicemail.on_audio(True, 1.0)
    rt.voicemail.on_audio(True, 1.15)
    assert not rt.voicemail.open and rt.voicemail.reason == "beep"  # the verdict closed the window
    assert await pl.tick(rt, rt.started_at + 1.2) is True
    assert rt.call.outcome == Outcome.VOICEMAIL and rt.end is not None and rt.end.reason == "voicemail"
    first = rt.end
    await pl.tick(rt, rt.started_at + 1.5)
    await pl.on_voicemail(rt)
    assert rt.end is first and rt.worker.frames == []


async def test_a_monologue_verdict_ends_the_call_as_voicemail(settings: Settings) -> None:
    rt = runtime(settings)
    rt.voicemail.start(0)
    rt.voicemail.on_user_started(0.5)
    await pl.tick(rt, 7.1)
    assert rt.call.outcome == Outcome.VOICEMAIL and rt.voicemail.reason == "monologue"


async def test_voicemail_cuts_short_an_ending_already_under_way(settings: Settings) -> None:
    rt = runtime(settings)
    rt.request_end("tool_end", grace_s=15.0)
    rt.voicemail.start(0)
    rt.voicemail.on_transcript("Please leave a message after the tone", 1.0)
    await pl.on_voicemail(rt)
    assert rt.call.outcome == Outcome.VOICEMAIL and rt.end is not None and rt.end.deadline <= rt.end.at + 0.01


async def test_a_failed_call_is_not_relabelled_voicemail(settings: Settings) -> None:
    rt = runtime(settings)
    await rt.fail("stt_error")
    rt.voicemail.start(0)
    rt.voicemail.on_transcript("leave a message", 1.0)
    await pl.on_voicemail(rt)
    assert rt.call.outcome == Outcome.ERROR


async def test_tts_failure_ends_without_speaking(settings: Settings) -> None:
    rt = runtime(settings)
    await rt.fail("tts_error", can_speak=False)
    assert rt.worker.frames == [] and rt.end is not None and rt.end.deadline == rt.end.at


async def test_max_duration_says_goodbye(settings: Settings) -> None:
    rt = runtime(settings, maxDurationS=60)
    assert await pl.tick(rt, rt.started_at + 59) is False and rt.end is None
    assert await pl.tick(rt, rt.started_at + 61) is False
    assert rt.end is not None and rt.end.reason == "max_duration"


async def test_transcript_batches_go_out_as_events(settings: Settings) -> None:
    rt = runtime(settings)
    for i in range(6):
        rt.transcript.add("user", f"line {i}")
    await pl.tick(rt, rt.started_at + 1)
    await asyncio.sleep(0)
    assert rt.posted[0][0] == "transcript" and len(rt.posted[0][1]["turns"]) == 6  # type: ignore[attr-defined]


async def test_the_pipeline_wires_up_without_network(settings: Settings) -> None:
    """Builds every Pipecat service, the turn strategies and the worker against the pinned pipecat (nothing connects
    until a StartFrame), so an API drift fails here rather than on a live call."""
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    tools = [{"name": "optOut", "description": "Stop calls", "input_schema": {"type": "object", "properties": {}}}]
    rt = runtime(settings, tools=tools)
    rt.worker = None
    built = pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert built.worker is rt.worker and rt.audiobuffer is built.audiobuffer
    assert built.llm.has_function("optOut")


def test_languages_map_to_indian_locales() -> None:
    assert pl.pipecat_language("hi").value == "hi-IN"
    assert pl.pipecat_language("ta-IN").value == "ta-IN"
    assert pl.pipecat_language("fr").value == "en-IN"


async def test_turns_and_activity_go_out_on_the_next_tick(settings: Settings) -> None:
    rt = runtime(settings)
    rt.bot_text, rt.cut_in = ["Hello", "there"], True
    pl.flush_bot_text(rt)
    await pl.apply_action(rt, Action.CHECK_IN)
    rt.turn.start(rt.started_at)
    await pl.tick(rt, rt.started_at + 1)
    await asyncio.sleep(0)
    posted = dict(rt.posted)  # type: ignore[attr-defined]
    assert posted["transcript"]["turns"][0]["interrupted"] is True and rt.cut_in is False
    assert posted["activity"]["items"][0]["kind"] == "silence" and posted["activity"]["items"][0]["step"] == "check_in"
    assert rt.activity == []


async def test_a_failure_is_noted_and_the_system_hangs_up(settings: Settings) -> None:
    rt = runtime(settings)
    await rt.fail("llm_error")
    assert [i["kind"] for i in rt.activity] == ["failure"]
    pl.mark_ending(rt, rt.end.reason)  # type: ignore[union-attr]
    assert (rt.call.hangup_by, rt.call.end_reason, rt.stopping) == ("system", "llm_error", True)


def test_hang_up_side(settings: Settings) -> None:
    for reason, side in (("tool_end", "agent"), ("silence", "agent"), ("hangup", "operator"), ("max_duration", "system")):
        rt = runtime(settings)
        pl.mark_ending(rt, reason)
        assert (rt.call.hangup_by, rt.call.end_reason) == (side, reason)
    rt = runtime(settings)
    rt.call.hangup_by, rt.call.end_reason = "caller", "remote_hangup"
    pl.mark_ending(rt, "tool_end")
    assert rt.call.hangup_by == "caller"


def test_an_agent_line_is_timed_from_when_it_started(settings: Settings) -> None:
    rt = runtime(settings)
    rt.bot_text, rt.bot_since = ["Hello"], 60.0
    pl.flush_bot_text(rt)
    assert rt.transcript.turns[0]["at"] == "1970-01-01T00:01:00.000+00:00" and rt.bot_since is None


async def test_a_background_result_waits_for_a_quiet_moment(settings: Settings) -> None:
    from pipecat.frames.frames import LLMMessagesAppendFrame

    rt = runtime(settings)
    rt.queue_result("requestChange", "Background task requestChange finished: logo is bigger")
    now = rt.results[0][2]
    rt.turn.bot_speaking = True
    await pl.flush_results(rt, now + 1)
    assert rt.worker.frames == [] and len(rt.results) == 1
    rt.turn.bot_speaking = False
    await pl.flush_results(rt, now + 2)
    m = rt.worker.frames[-1]
    assert isinstance(m, LLMMessagesAppendFrame) and m.run_llm is True
    assert m.messages[0]["role"] == "developer" and "logo is bigger" in m.messages[0]["content"]
    assert rt.results == [] and rt.activity[-1]["kind"] == "tool_result"


async def test_a_background_result_goes_in_after_the_wait_unless_they_talk(settings: Settings) -> None:
    rt = runtime(settings)
    rt.queue_result("publishSite", "Background task publishSite finished: live")
    now = rt.results[0][2]
    rt.turn.tools_in_flight = 1
    rt.turn.user_speaking = True
    await pl.flush_results(rt, now + pl.RESULT_MAX_WAIT_S + 1)
    assert rt.worker.frames == []
    rt.turn.user_speaking = False
    await pl.flush_results(rt, now + pl.RESULT_MAX_WAIT_S + 2)
    assert len(rt.worker.frames) == 1 and rt.results == []


def test_the_call_takes_only_the_model_settings_it_allows(settings: Settings) -> None:
    cfg = merge(None, settings)
    assert pl.llm_settings(None, cfg, settings) == (settings.llm_model, settings.llm_effort, settings.llm_max_tokens)
    assert pl.llm_settings({"model": "claude-sonnet-5-5", "effort": "high", "maxTokens": 700}, cfg, settings) == ("claude-sonnet-5-5", "high", 700)
    # an unknown model or effort keeps the configured one; the reply cap is clamped to 100-1000
    assert pl.llm_settings({"model": "gpt-9", "effort": "max", "maxTokens": 5}, cfg, settings) == (settings.llm_model, settings.llm_effort, 100)
    assert pl.llm_settings({"maxTokens": 9999}, cfg, settings)[2] == 1000
    assert pl.llm_settings({"maxTokens": "lots"}, cfg, settings)[2] == settings.llm_max_tokens


async def test_a_background_result_is_traced_when_it_arrives_and_again_when_told(settings: Settings) -> None:
    rt = runtime(settings)
    rt.queue_result("publishSite", "Background task publishSite finished: live")
    assert [(i["kind"], i["tool"], i["step"]) for i in rt.activity] == [("tool_finished", "publishSite", "background")]
    await pl.flush_results(rt, rt.results[0][2] + 1)
    assert [i["kind"] for i in rt.activity] == ["tool_finished", "tool_result"]


async def test_an_injected_result_is_one_developer_note_with_every_finished_task(settings: Settings) -> None:
    rt = runtime(settings)
    rt.queue_result("a", "A done")
    rt.queue_result("b", "B done")
    await pl.flush_results(rt, rt.results[0][2] + 1)
    assert len(rt.worker.frames) == 1
    body = rt.worker.frames[0].messages[0]["content"]
    assert pl.BACKGROUND_RESULT_NOTE in body and "A done" in body and "B done" in body


async def test_the_pipeline_wires_up_with_a_workflow_calls_speech_and_model(settings: Settings, monkeypatch: Any) -> None:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    seen: list[Any] = []
    real_stt, real_tts = pl.build_stt, pl.build_tts
    monkeypatch.setattr(pl, "build_stt", lambda *a: seen.append(("stt", a[3])) or real_stt(*a))
    monkeypatch.setattr(pl, "build_tts", lambda *a: seen.append(("tts", a[5])) or real_tts(*a))
    speech = {"stt": {"language": "ta", "model": "saaras:v4", "mode": "translate"}, "tts": {"voice": "ritu", "speed": 1.3, "language": "en"}}
    rt = runtime(settings, speech=speech, llm={"model": "claude-sonnet-5-5", "effort": "medium", "maxTokens": 300})
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert seen == [("stt", speech["stt"]), ("tts", speech["tts"])]
    assert rt.call.usage["llm"]["model"] == "claude-sonnet-5-5"
    assert rt.llm._settings.effort == "medium" and rt.llm._settings.thinking.type == "between_tools"
    assert rt.call.usage["stt"]["model"] == "saaras:v4"
    assert rt.tts._settings.voice == "ritu" and rt.tts._settings.pace == 1.3


async def test_a_tool_the_dispatcher_runs_reaches_the_call_trace(settings: Settings) -> None:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    rt = runtime(settings, tools=[{"name": "ping", "description": "d", "input_schema": {"type": "object", "properties": {}}}])
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    await rt.dispatcher.dispatch("ping", {})
    assert [i["kind"] for i in rt.activity] == ["tool_started", "tool_finished"]
    assert rt.activity[0]["tool"] == "ping" and rt.activity[0]["step"] == "wait" and rt.activity[1]["detail"] == "ok"


async def test_each_tool_call_carries_the_callers_newest_words(settings: Settings) -> None:
    from voice_service.controller import ToolResult

    sent: list[tuple[str, str | None]] = []

    class Backend:
        async def call_tool(self, call_id: str, tool: str, args: dict[str, Any], **kw: Any) -> ToolResult:
            sent.append((tool, kw.get("heard")))
            return ToolResult(ok=True, data={"started": True})

    rt = runtime(settings, tools=[{"name": "save", "quiet": True}, {"name": "build", "background": True}])
    rt.deps.controller = Backend()  # type: ignore[assignment]
    d = pl.build_dispatcher(rt, None, None)
    await d.dispatch("askTeam", {})
    assert sent == [("askTeam", None)]  # nothing heard yet: no `heard` at all
    for i in range(1, 7):
        rt.transcript.add("user", f"Line {i}.")
        rt.transcript.add("agent", f"Answer {i}.")
    await d.dispatch("askTeam", {})
    await d.dispatch("build", {}, "tc-1")
    await d.dispatch("save", {}, spoke=True)
    await d._behind  # type: ignore[misc]
    newest = "Line 3. | Line 4. | Line 5. | Line 6."
    assert sent == [("askTeam", None), ("askTeam", newest), ("build", newest), ("save", newest)]
    rt.live = SimpleNamespace(user_text=" and one more ")  # Live: what they are still saying is not in the transcript yet
    assert pl.heard_lately(rt) == newest + " | and one more"
    rt.live = None
    rt.transcript.add("user", "x" * 2000)
    assert pl.heard_lately(rt) == "x" * pl.HEARD_MAX  # the newest words stay


def test_the_session_limit_on_tool_calls_per_turn_reaches_the_dispatcher(settings: Settings) -> None:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    rt = runtime(settings, maxToolCallsPerTurn=2)
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert rt.dispatcher.max_per_turn == 2


# ── the greeting ──

READY = ReadyAudio("Namaste!", "sarvam", b"\x01\x00" * 800)


class GreetingTTS(FakeTTS):
    ready: Any = None

    def set_ready(self, audio: Any) -> None:
        self.ready = audio


class FakeHold:
    """Stands in for ReplyHold: may the model speak yet?"""

    released = False

    async def release(self) -> None:
        self.released = True


def picked_up(settings: Settings, audio: ReadyAudio | None, after_s: float = 0) -> tuple[pl.CallRuntime, GreetingTTS, FakeHold]:
    """A call whose greeting was made while it rang: `audio`, there in `after_s`, or None when that failed."""
    rt, tts = runtime(settings), GreetingTTS()
    rt.tts = tts
    rt.turn.start(time.monotonic())
    rt.greeting._voice = asyncio.ensure_future(asyncio.sleep(after_s, audio))
    return rt, tts, FakeHold()


@pytest.mark.parametrize(
    ("audio", "after_s", "said"),
    [(READY, 0, "ready"), (READY, 60, "live"), (replace(READY, engine="azure"), 0, "live"), (None, 0, "live")],
    ids=["ready", "too late", "another engine's", "failed"],
)
async def test_the_greeting_is_said_once_from_its_audio_or_live(
    settings: Settings, audio: ReadyAudio | None, after_s: float, said: str
) -> None:
    from pipecat.frames.frames import TTSSpeakFrame

    rt, tts, hold = picked_up(replace(settings, greeting_grace_s=0.01), audio, after_s)
    opening = asyncio.ensure_future(pl.open_with_greeting(rt, tts, "sarvam", hold))
    await until(lambda: tts.frames)
    (line,) = tts.frames
    assert isinstance(line, TTSSpeakFrame) and line.text == rt.session.greeting and rt.worker.frames == []
    assert line.interruptible is False and line.append_to_context is False  # the model has it from the start
    assert rt.greeting.source == said and tts.ready is (READY if said == "ready" else None)
    assert rt.gate.notice_queued and not rt.gate.open and not hold.released
    rt.greeting.started(time.monotonic())
    await asyncio.wait_for(opening, 10)
    assert hold.released and len(tts.frames) == 1


async def test_a_greeting_spoken_live_waits_for_the_connection(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    waits: list[Any] = []
    connected = asyncio.Event()

    async def wait_connected(service: Any, timeout: float) -> bool:
        waits.append((service, timeout))
        await connected.wait()
        return True

    monkeypatch.setattr(speech_services, "wait_connected", wait_connected)
    rt, tts, hold = picked_up(settings, None)
    opening = asyncio.ensure_future(pl.open_with_greeting(rt, tts, "sarvam", hold))
    await until(lambda: waits)
    assert waits == [(tts, pl.CONNECT_WAIT_S)] and tts.frames == [] and rt.greeting.queued_at is None  # its 3 s haven't begun
    connected.set()
    await until(lambda: tts.frames)
    assert rt.greeting.connect_s == 0
    rt.request_end("hangup")
    await asyncio.wait_for(opening, 10)


@pytest.mark.parametrize(("ahead", "limit"), [(True, START_S), (False, 6.0)], ids=["connected ahead", "connects with the line"])
async def test_a_greeting_without_any_sound_ends_the_call_before_something_else_is_said(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, ahead: bool, limit: float
) -> None:
    async def wait_connected(_service: Any, _timeout: float) -> bool:
        return ahead

    monkeypatch.setattr(speech_services, "wait_connected", wait_connected)
    rt, tts, hold = picked_up(settings, None)
    opening = asyncio.ensure_future(pl.open_with_greeting(rt, tts, "sarvam", hold))
    await until(lambda: tts.frames)
    assert rt.greeting.queued_at is not None
    assert await pl.tick(rt, rt.greeting.queued_at + limit - 0.1) is False and rt.end is None
    assert await pl.tick(rt, rt.greeting.queued_at + limit + 0.1) is True
    assert rt.call.outcome == Outcome.ERROR and rt.call.error_reason == "tts_error"
    await asyncio.wait_for(opening, 10)
    assert len(tts.frames) == 1 and rt.worker.frames == []  # no apology either: no voice, no notice
    assert not hold.released and not rt.gate.open


async def test_a_greeting_heard_just_after_its_limit_lets_the_reply_through(settings: Settings) -> None:
    rt, tts, hold = picked_up(settings, None)
    opening = asyncio.ensure_future(pl.open_with_greeting(rt, tts, "sarvam", hold))
    await until(lambda: tts.frames)
    rt.greeting.queued_at = time.monotonic() - 6
    await asyncio.sleep(0.01)
    assert rt.greeting.lost(time.monotonic()) and not hold.released and not opening.done()
    rt.greeting.started(time.monotonic())
    await asyncio.wait_for(opening, 10)
    assert hold.released and await pl.tick(rt, time.monotonic()) is False and rt.end is None


@pytest.mark.parametrize("pending", ["a reply", "a result"])
async def test_nothing_else_is_said_before_the_greeting_is_heard(settings: Settings, pending: str) -> None:
    rt, now = runtime(settings), time.monotonic()
    rt.greeting.open(now, settings, now)
    rt.turn.start(now)
    if pending == "a reply":
        rt.turn.on_user_stopped(now - 5)  # late enough for a filler
    else:
        rt.queue_result("lookup", "The shop is on the map.")
    assert await pl.tick(rt, now) is False and rt.worker.frames == []
    rt.greeting.started(now)
    assert await pl.tick(rt, now) is False and len(rt.worker.frames) == 1


@pytest.mark.parametrize("playing", [False, True], ids=["before the greeting", "during it"])
async def test_the_apology_does_not_pass_for_the_recording_notice(settings: Settings, playing: bool) -> None:
    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame

    rt = runtime(settings)
    rt.tts = FakeTTS()
    rt.gate.queue_notice()
    if playing:
        await seen(rt, BotStartedSpeakingFrame())
    await rt.fail("llm_error")
    if playing:
        await seen(rt, BotStoppedSpeakingFrame())
    await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame())
    assert len(rt.tts.frames) == 1 and not rt.gate.open
    assert (rt.greeting.started_at is not None) is playing  # nor is it timed as the greeting


def about_to_greet(settings: Settings, source: str = "live") -> pl.CallRuntime:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    rt = runtime(settings)
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    rt.worker, rt.audiobuffer = FakeWorker(), None
    rt.greeting.source, rt.greeting.whole, rt.greeting.queued_at = source, source == "ready", time.monotonic()
    rt.gate.queue_notice()
    return rt


async def happens(rt: pl.CallRuntime, step: str) -> None:
    """One step of a line on its way out."""
    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame, TTSStartedFrame, TTSStoppedFrame

    if step == "speaks":
        await seen(rt, TTSStartedFrame(context_id="greeting"), BotStartedSpeakingFrame())
    elif step == "quiet":  # comes for its end, and for their words in a pause of it
        await seen(rt, BotStoppedSpeakingFrame())
    elif step == "handed over":  # to its end, by its voice
        await seen(rt, TTSStoppedFrame(context_id="greeting"))
    elif step == "played":
        await seen(rt, TTSStoppedFrame(context_id="greeting"), first=False)
    elif step == "tick":  # right behind the step before it, however slow the machine
        await pl.tick(rt, rt.turn.last_activity)
    else:
        rt.tts.on_broken_off("greeting" if step == "breaks" else "next")


@pytest.mark.parametrize(
    ("source", "steps", "recorded"),
    [
        ("live", ["handed over", "quiet", "played"], True),
        ("live", ["breaks", "handed over", "quiet"], False),
        ("live", ["quiet", "breaks", "tick"], False),
        ("live", ["handed over", "breaks in the next line", "quiet", "played"], True),
        ("ready", ["breaks", "quiet"], True),
    ],
    ids=["heard", "broken off", "broken off in the quiet", "a later line broken off", "made ahead"],
)
async def test_the_recording_opens_only_behind_a_greeting_heard_to_its_end(
    settings: Settings, source: str, steps: list[str], recorded: bool
) -> None:
    rt = about_to_greet(settings, source)
    for step in ["speaks", *steps]:
        assert rt.greeting.finished_at is None and not rt.gate.open
        await happens(rt, step)
    assert rt.greeting.finished_at is not None and rt.gate.open is recorded and rt.introduce is not recorded
    for step in ("speaks", "handed over", "quiet", "played"):  # whatever comes after it
        await happens(rt, step)
    assert rt.gate.open is recorded and rt.end is None


@pytest.mark.parametrize(
    "rest", [["handed over", "speaks", "quiet"], ["handed over"]], ids=["in the middle of it", "just before its end is known"]
)
async def test_a_pause_they_speak_in_does_not_end_the_greeting(settings: Settings, rest: list[str]) -> None:
    rt = about_to_greet(settings)
    for step in ["speaks", "quiet", *rest]:
        await happens(rt, step)
        await happens(rt, "tick")
        assert rt.greeting.finished_at is None and not rt.gate.open and not rt.introduce
    await happens(rt, "played")
    assert rt.greeting.finished_at is not None and rt.gate.open and not rt.introduce


async def broke_off(settings: Settings, now: float) -> pl.CallRuntime:
    """A call whose greeting has just broken off."""
    rt = runtime(settings)
    rt.greeting.started_at, rt.greeting.broken = now - 1, True
    rt.turn.start(now - 2)
    rt.turn.on_bot_started(now - 1)
    rt.turn.on_bot_stopped(now)
    await pl.greeted(rt, now)
    return rt


async def test_after_a_broken_greeting_the_model_says_once_who_is_calling(settings: Settings) -> None:
    from pipecat.frames.frames import LLMMessagesAppendFrame

    now = time.monotonic()
    rt = await broke_off(settings, now)
    await pl.tick(rt, now + pl.INTRODUCE_AFTER_S - 0.1)
    assert rt.worker.frames == []  # they may be about to speak
    for later in (0.1, 1.0, 2.0):
        await pl.tick(rt, now + pl.INTRODUCE_AFTER_S + later)
    (note,) = rt.worker.frames
    assert isinstance(note, LLMMessagesAppendFrame) and note.run_llm is True
    assert note.messages == [{"role": "developer", "content": pl.BROKEN_NOTE}] and rt.end is None


@pytest.mark.parametrize("coming", ["a reply they are owed", "a reply begun", "the rest of the greeting"])
async def test_nobody_is_introduced_when_words_are_on_their_way(settings: Settings, coming: str) -> None:
    from pipecat.frames.frames import LLMFullResponseStartFrame

    now = time.monotonic()
    rt = await broke_off(settings, now)
    if coming == "a reply they are owed":
        rt.turn.on_user_stopped(now)
    elif coming == "a reply begun":
        rt.llm = object()
        await seen(rt, LLMFullResponseStartFrame(), source=rt.llm)
    else:
        rt.turn.on_bot_started(now)
    for later in (0.1, 1.0, 2.0):
        await pl.tick(rt, now + later)
    assert rt.worker.frames == [] and rt.end is None


async def test_the_introduction_waits_while_they_speak(settings: Settings) -> None:
    now = time.monotonic()
    rt = await broke_off(settings, now)
    rt.turn.on_user_started(now + 0.1)
    await pl.tick(rt, now + 5)
    rt.turn.on_user_stopped(now + 5, reply_owed=False)  # a cough: no reply will come for it
    await pl.tick(rt, now + 5.1)
    assert rt.worker.frames == []
    await pl.tick(rt, now + 5.1 + pl.INTRODUCE_AFTER_S)
    assert len(rt.worker.frames) == 1


async def test_a_call_that_is_ending_is_not_greeted(settings: Settings) -> None:
    rt, tts, hold = picked_up(settings, READY)
    rt.request_end("hangup")
    await pl.open_with_greeting(rt, tts, "sarvam", hold)
    assert tts.frames == [] and not rt.gate.notice_queued
    # Nor one that ends while the audio is waited for.
    rt, tts, hold = picked_up(replace(settings, greeting_grace_s=60.0), READY, after_s=0.05)
    opening = asyncio.ensure_future(pl.open_with_greeting(rt, tts, "sarvam", hold))
    await asyncio.sleep(0)
    rt.request_end("voicemail")
    await asyncio.wait_for(opening, 10)
    assert tts.frames == [] and not rt.gate.notice_queued


async def test_the_greeting_is_timed_written_down_once_and_opens_the_recording_when_it_has_played(settings: Settings) -> None:
    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame, TTSTextFrame

    rt = runtime(settings)
    rt.talk.picked_up_at = time.monotonic() - 1
    rt.greeting.whole = True  # made ahead
    rt.gate.queue_notice()
    await seen(rt, BotStartedSpeakingFrame(), TTSTextFrame(text=rt.session.greeting, text_type="sentence"))
    first = rt.greeting.started_at
    assert first is not None and not rt.gate.open
    await seen(rt, BotStoppedSpeakingFrame())
    assert rt.gate.open
    await seen(rt, BotStartedSpeakingFrame(), TTSTextFrame(text="And now?", text_type="sentence"), BotStoppedSpeakingFrame())
    assert rt.greeting.started_at == first
    assert [(t["role"], t["text"]) for t in rt.transcript.turns] == [("agent", rt.session.greeting), ("agent", "And now?")]
    metrics = rt.talk.report(time.monotonic())
    assert metrics is not None and metrics["greetingDelayMs"] >= 1000


async def test_a_greeting_they_hang_up_on_opens_no_recording(settings: Settings) -> None:
    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame

    rt = runtime(settings)
    rt.greeting.whole = True
    rt.gate.queue_notice()
    await seen(rt, BotStartedSpeakingFrame())
    rt.left = True
    await seen(rt, BotStoppedSpeakingFrame())
    assert not rt.gate.open


@pytest.mark.parametrize(
    ("greeting", "said", "owed"),
    [("Is this Kumar Stores?", "Hello?", False), ("Is this Kumar Stores?", "Hello? Yes.", True), ("This is Priya.", "Hello?", True)],
    ids=["a hello", "an answer", "a greeting that asks nothing"],
)
async def test_nobody_waits_for_a_reply_the_greeting_has_given(settings: Settings, greeting: str, said: str, owed: bool) -> None:
    from pipecat.frames.frames import (
        BotStartedSpeakingFrame,
        TranscriptionFrame,
        UserStartedSpeakingFrame,
        UserStoppedSpeakingFrame,
    )

    rt = runtime(settings, greeting=greeting)
    rt.turn_params = SimpleNamespace(empty_user_turn=None)
    rt.gate.queue_notice()
    await seen(rt, BotStartedSpeakingFrame(), UserStartedSpeakingFrame(), TranscriptionFrame(said, "", ""), UserStoppedSpeakingFrame())
    assert (rt.turn.awaiting_reply_since is not None) is owed
    assert pl.greeting_answers(rt, said) is not owed  # what holds the reply back goes by the same
    assert (rt.turn_params.empty_user_turn is not None) is owed  # a cough from now on may cut that reply off


async def test_a_turn_without_words_is_asked_about_only_after_the_greeting(settings: Settings) -> None:
    from unittest.mock import MagicMock

    from pipecat.frames.frames import BotStartedSpeakingFrame, BotStoppedSpeakingFrame
    from pipecat.serializers.exotel import ExotelFrameSerializer

    rt = runtime(settings)
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    rt.audiobuffer = None
    assert rt.turn_params.empty_user_turn is None  # a cough over the greeting: it plays on
    rt.greeting.whole = True
    rt.gate.queue_notice()
    await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame())
    assert rt.greeting.finished_at is not None and rt.turn_params.empty_user_turn.interrupted_prompt


async def test_a_call_runs_on_what_was_prepared_while_it_rang(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    from voice_service.speech_services import ReplyHold

    rt = runtime(settings)
    rt.worker = None
    vad, _ = rt.greeting.models["pipeline"] = pl.turn_models(settings)
    monkeypatch.setattr(pl, "turn_models", None)  # loading them again would fail
    spent = {"tts": {"provider": "sarvam", "model": "bulbul:v3", "chars": 70}, "live": {"provider": "google", "costInr": 0.5}}
    rt.call.usage = spent
    built = pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert set(rt.call.usage) == {"llm", "stt", "tts", "live"}
    assert (rt.call.usage["tts"], rt.call.usage["live"]) == (spent["tts"], spent["live"])
    assert isinstance(built.llm.previous, ReplyHold) and callable(rt.tts.set_ready)
    assert vad.on_window == rt.greeting.heard  # the greeting waits for their hello


async def test_each_answer_says_where_its_wait_went(settings: Settings) -> None:
    from pipecat.frames.frames import (
        BotStartedSpeakingFrame,
        BotStoppedSpeakingFrame,
        LLMTextFrame,
        TranscriptionFrame,
        UserStartedSpeakingFrame,
        UserStoppedSpeakingFrame,
        VADUserStartedSpeakingFrame,
        VADUserStoppedSpeakingFrame,
    )

    rt = runtime(settings)
    rt.llm = object()
    await seen(rt, VADUserStartedSpeakingFrame(start_secs=0.2), UserStartedSpeakingFrame(), VADUserStoppedSpeakingFrame(stop_secs=0.2))
    await seen(rt, TranscriptionFrame("We make sweets.", "", ""), UserStoppedSpeakingFrame())
    await seen(rt, LLMTextFrame("Super!"), source=rt.llm)
    await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame(), BotStartedSpeakingFrame())  # the second is not an answer
    (item,) = [i for i in rt.activity if i["kind"] == "answer"]
    assert "soundMs" not in item and item["hearMs"] >= 200 and item["waitMs"] == pytest.approx(item["hearMs"] + item["thinkMs"] + item["voiceMs"], abs=2)


@pytest.mark.parametrize("over", [None, "stopping", "left", "live"])
async def test_what_came_of_a_quiet_tool_is_a_note_for_the_model(settings: Settings, over: str | None) -> None:
    rt = runtime(settings)
    if over:
        setattr(rt, over, True)
    await rt.news("startPreview", {"ok": True, "news": "WhatsApp-ல அனுப்பியாச்சு."})
    if over:
        assert rt.worker.frames == []
        return
    (frame,) = rt.worker.frames
    assert frame.run_llm is False  # nobody waits for a word about it
    (note,) = frame.messages
    assert note["role"] == "developer" and note["content"].startswith(pl.NEWS_NOTE) and "அனுப்பியாச்சு" in note["content"]
