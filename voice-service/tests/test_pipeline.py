"""The pipeline's own decisions, with a fake worker: no audio, no network."""

from typing import Any

from conftest import FakeController, make_session

from voice_service import phrases
from voice_service import pipeline as pl
from voice_service.calls import Call, Outcome
from voice_service.config import Settings
from voice_service.conversation import Action, TurnState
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


async def test_voicemail_ends_immediately_without_a_message(settings: Settings) -> None:
    rt = runtime(settings)
    rt.voicemail.start(0)
    rt.voicemail.on_transcript("Please leave a message after the beep", 2)
    await pl.on_voicemail(rt)
    assert rt.call.outcome == Outcome.VOICEMAIL and rt.end is not None and rt.end.reason == "voicemail"
    assert await pl.tick(rt, rt.end.at) is True
    assert rt.worker.frames == []  # nothing was said


async def test_filler_and_check_in_actions(settings: Settings) -> None:
    from pipecat.frames.frames import LLMMessagesAppendFrame, TTSSpeakFrame

    rt = runtime(settings, language="ta")
    rt.tts = FakeTTS()
    await pl.apply_action(rt, Action.FILLER)
    # Straight to TTS (a stuck LLM can't hold it), and marked so its audio doesn't count as the reply.
    f = rt.tts.frames[-1]
    assert isinstance(f, TTSSpeakFrame) and f.text == "ஒரு நிமிடம்." and f.append_to_context is False
    assert rt.turn.filler_pending and rt.worker.frames == []
    await pl.apply_action(rt, Action.CHECK_IN)
    m = rt.worker.frames[-1]
    assert isinstance(m, LLMMessagesAppendFrame) and m.run_llm and m.messages[0]["role"] == "developer"
    await pl.apply_action(rt, Action.GOODBYE)
    assert rt.end is not None and rt.end.reason == "silence"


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
    import asyncio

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
    import asyncio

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
    speech = {"stt": {"language": "ta", "model": "saarika:v2.5", "mode": "translate"}, "tts": {"voice": "ritu", "speed": 1.3, "language": "en"}}
    rt = runtime(settings, speech=speech, llm={"model": "claude-sonnet-5-5", "effort": "medium", "maxTokens": 300})
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert seen == [("stt", speech["stt"]), ("tts", speech["tts"])]
    assert rt.call.usage["llm"]["model"] == "claude-sonnet-5-5"
    assert rt.call.usage["stt"]["model"] == "saarika:v2.5"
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


def test_the_session_limit_on_tool_calls_per_turn_reaches_the_dispatcher(settings: Settings) -> None:
    from unittest.mock import MagicMock

    from pipecat.serializers.exotel import ExotelFrameSerializer

    rt = runtime(settings, maxToolCallsPerTurn=2)
    rt.worker = None
    pl.build_pipeline(MagicMock(), rt, ExotelFrameSerializer(stream_sid="s1", call_sid="c1"))
    assert rt.dispatcher.max_per_turn == 2
