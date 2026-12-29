import pytest

from voice_service.config import load_settings
from voice_service.conversation import WINDOW_S, Action, GreetingCue, ProviderWatch, TurnState


def run(t: TurnState, start: float, end: float, step: float = 0.25) -> list[tuple[float, Action]]:
    out = []
    now = start
    while now <= end:
        a = t.tick(now)
        if a:
            out.append((now, a))
        now = round(now + step, 4)
    return out


def heard(*spells: tuple[bool, int], at_once: float | None = None, late: float = 0.0, **kw: float) -> tuple[GreetingCue, list[int]]:
    """A cue for a line that opened at 10 s, told what came down it: (a voice?, windows of 32 ms), one after the other as it
    was said (`late`: how long after the line opened that began), or all of it `at_once`. Also returns the windows at which
    it noticed that they started or stopped."""
    c, changes, n = GreetingCue(opened_at=10, **kw), [], 0
    for voice, windows in spells:
        for _ in range(windows):
            n += 1
            if c.on_window(voice, 10 + late + n * WINDOW_S if at_once is None else at_once):
                changes.append(n)
    return c, changes


def test_the_greeting_starts_after_the_delay_when_they_are_silent() -> None:
    c, _ = heard((False, 5))
    assert [c.wait_s(t) for t in (10, 10.3, 10.4, 11)] == pytest.approx([0.4, 0.1, 0, 0])


def test_the_greeting_waits_for_their_hello_and_a_short_pause() -> None:
    c, changes = heard((False, 2), (True, 18))  # from 10.064, still going at 10.64
    assert changes == [5] and c.wait_s(10.4) == pytest.approx(1.6)  # until they stop, and not past the limit
    c, changes = heard((False, 2), (True, 18), (False, 20))
    assert changes == [5, 35] and c.hello_ended_at == pytest.approx(10.64)
    assert [c.wait_s(t) for t in (11.12, 11.42)] == pytest.approx([0.3, 0])  # quiet for 0.48 s, and the pause: 0.78 s after it
    c, changes = heard((False, 2), (True, 18), (False, 20), (True, 5))  # they go on
    assert changes == [5, 35, 43] and c.wait_s(11.5) == pytest.approx(0.5)
    assert c.hello_ended_at == pytest.approx(10.64)


def test_their_hello_is_timed_by_the_audio_and_not_by_when_the_line_opened() -> None:
    c, _ = heard((True, 10), (False, 20), late=0.2)
    assert c.hello_ended_at == pytest.approx(10.52)
    c, _ = heard((True, 10), (False, 20), at_once=10.96)  # the pipeline started late
    assert c.hello_ended_at == pytest.approx(10.32)


def test_a_hello_already_over_does_not_hold_the_greeting() -> None:
    c, _ = heard((True, 10), (False, 20), delay_s=1.0)
    assert not c.speaking and c.wait_s(10.9) == pytest.approx(0.1)


def test_a_pipeline_that_starts_late_first_hears_what_it_missed() -> None:
    c = GreetingCue(opened_at=10, listening_at=11)
    assert [c.wait_s(t) for t in (11, 11.1)] == pytest.approx([0.1, 0])
    c, _ = heard((True, 34), at_once=11.09, listening_at=11)
    assert c.wait_s(11.1) == pytest.approx(0.9)  # they are speaking
    assert GreetingCue(opened_at=10, listening_at=13).wait_s(13) == 0  # they have waited long enough


def test_the_greeting_never_waits_past_the_limit() -> None:
    c, _ = heard((True, 60))
    assert c.wait_s(11.9) == pytest.approx(0.1) and c.wait_s(12) == 0 and c.hello_ended_at is None  # still talking
    c, _ = heard((True, 45), (False, 16))
    assert not c.speaking and c.wait_s(11.93) == pytest.approx(0.07)  # a pause cut short
    late, _ = heard((True, 10), delay_s=1, max_wait_s=0.5)
    assert late.wait_s(10) == pytest.approx(1)  # a limit under the delay means the delay


def test_a_click_on_the_line_is_not_a_hello() -> None:
    c, changes = heard((True, 2), (False, 3), (True, 1), (False, 3))
    assert changes == [] and c.wait_s(10.4) == 0 and c.hello_ended_at is None


def test_the_end_of_their_last_words_is_known_and_a_click_is_no_word() -> None:
    c, _ = heard((True, 10), (False, 20), (True, 2), (False, 3))
    assert c.spoke_until == pytest.approx(10.32)
    c, _ = heard((True, 10), (False, 20), (True, 6))  # and they go on
    assert c.spoke_until == pytest.approx(11.152)
    assert heard((True, 2), (False, 3))[0].spoke_until is None


def test_the_greeting_times_come_from_env() -> None:
    s = load_settings({"VOICE_GREETING_DELAY_S": "0.6", "VOICE_GREETING_PAUSE_S": "0.2", "VOICE_GREETING_MAX_WAIT_S": "1.5",
                       "VOICE_GREETING_GRACE_S": "-1"})
    assert (s.greeting_delay_s, s.greeting_pause_s, s.greeting_max_wait_s, s.greeting_grace_s) == (0.6, 0.2, 1.5, 0)
    d = load_settings({})
    assert (d.greeting_delay_s, d.greeting_pause_s, d.greeting_max_wait_s, d.greeting_grace_s) == (0.4, 0.3, 2.0, 0.3)
    assert d.reactions and not load_settings({"VOICE_REACTIONS": "false"}).reactions


def test_silence_check_in_then_goodbye() -> None:
    t = TurnState(silence_s=14)
    t.start(0)
    t.on_bot_started(0)
    t.on_bot_stopped(2)  # greeting done
    acts = run(t, 2, 40)
    assert acts[0] == (16.0, Action.CHECK_IN)
    assert acts[1] == (30.0, Action.GOODBYE)
    assert len(acts) == 2 and t.ending


def test_speech_resets_the_check_in() -> None:
    t = TurnState(silence_s=14)
    t.start(0)
    assert run(t, 0, 14) == [(14.0, Action.CHECK_IN)]
    t.on_user_started(15)
    t.on_user_stopped(16)
    t.on_bot_started(17)
    t.on_bot_stopped(18)
    # Back to a first check-in, not a goodbye.
    assert run(t, 18, 32)[0] == (32.0, Action.CHECK_IN)


def test_no_action_while_anyone_is_speaking_or_a_tool_runs() -> None:
    t = TurnState(silence_s=5)
    t.start(0)
    t.on_bot_started(0)
    assert run(t, 0, 60) == []
    t.on_bot_stopped(60)
    t.on_tool_started(60)
    assert run(t, 60, 120) == []


def test_no_check_in_or_goodbye_while_a_change_they_asked_for_is_made() -> None:
    t = TurnState(silence_s=14)
    t.start(0)
    t.on_work(True, 10)
    assert run(t, 0, 70) == []
    t.on_work(False, 70)  # done: the silence is counted from here
    assert run(t, 70, 100) == [(84.0, Action.CHECK_IN), (98.0, Action.GOODBYE)]


def test_a_reply_owed_while_a_change_is_made_still_gets_its_filler() -> None:
    t = TurnState(silence_s=14, dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_work(True, 0)
    t.on_user_started(1)
    t.on_user_stopped(2)
    assert run(t, 2, 20) == [(5.0, Action.FILLER), (11.0, Action.APOLOGY_END)]


def test_dead_air_filler_then_apology() -> None:
    t = TurnState(silence_s=14, dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_user_started(1)
    t.on_user_stopped(2)  # reply owed from here
    acts = run(t, 2, 20)
    assert acts == [(5.0, Action.FILLER), (11.0, Action.APOLOGY_END)]


def test_reply_in_time_means_no_filler() -> None:
    t = TurnState(dead_air_s=3)
    t.start(0)
    t.on_user_stopped(1)
    t.on_bot_started(2.5)
    assert run(t, 1, 3) == []


def test_tool_wait_is_not_dead_air() -> None:
    t = TurnState(dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_user_stopped(1)
    t.on_tool_started(1.5)
    assert run(t, 1.5, 15) == []
    t.on_tool_finished(15)
    # The reply clock restarts when the tool returns.
    assert run(t, 15, 18.5) == [(18.0, Action.FILLER)]


def test_a_filler_does_not_count_as_the_reply() -> None:
    t = TurnState(dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_user_started(1)
    t.on_user_stopped(2)
    assert run(t, 2, 5) == [(5.0, Action.FILLER)]
    t.on_bot_started(5.25)  # "One moment."
    t.on_bot_stopped(6.0)
    assert run(t, 6.0, 20) == [(11.0, Action.APOLOGY_END)]


def test_the_reply_after_a_filler_clears_the_wait() -> None:
    t = TurnState(dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_user_stopped(2)
    assert run(t, 2, 5) == [(5.0, Action.FILLER)]
    t.on_bot_started(5.3)
    t.on_bot_stopped(6.1)
    t.on_bot_started(7.0)  # the reply
    t.on_bot_stopped(9.0)
    assert t.awaiting_reply_since is None and run(t, 9, 20) == []


def test_a_reply_played_right_behind_the_filler_clears_the_wait() -> None:
    t = TurnState(dead_air_s=3, stuck_s=9, filler_max_s=3)
    t.start(0)
    t.on_user_stopped(2)
    run(t, 2, 5)
    t.on_bot_started(5.3)
    t.on_bot_stopped(10.0)  # one segment: filler, then the reply without a gap
    assert t.awaiting_reply_since is None and run(t, 10, 20) == []


def test_a_tool_filler_keeps_the_reply_clock_for_after_the_tool() -> None:
    t = TurnState(dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_user_stopped(1)
    t.on_tool_started(1.5)
    t.on_filler_queued()
    t.on_bot_started(3.3)
    t.on_bot_stopped(4.0)
    t.on_tool_finished(6)
    assert run(t, 6, 16) == [(9.0, Action.FILLER), (15.0, Action.APOLOGY_END)]


def test_a_turn_nothing_was_transcribed_in_owes_no_reply() -> None:
    t = TurnState(silence_s=14, dead_air_s=3, stuck_s=9)
    t.start(0)
    t.on_user_started(1)
    t.on_user_stopped(1.5, reply_owed=False)  # a cough
    assert run(t, 1.5, 15.5) == [(15.5, Action.CHECK_IN)]


def test_watch_stt_errors_without_a_transcript_fail() -> None:
    w = ProviderWatch(stt_max_errors=3)
    w.on_stt_error()
    w.on_stt_error()
    w.on_transcript()  # it recovered
    w.on_stt_error()
    w.on_stt_error()
    assert w.tick(0) is None
    w.on_stt_error()
    assert w.tick(0) == "stt_error"


def test_watch_speech_that_never_gets_a_transcript_is_a_dead_stt() -> None:
    w = ProviderWatch(stt_miss_speech_s=1.5)
    w.on_user_turn_started()
    w.on_speech_started(10.0)
    w.on_speech_stopped(12.2)
    assert w.on_user_turn_stopped(17.0) is False
    assert w.tick(17.0) == "stt_timeout"


def test_watch_a_short_noise_or_a_heard_turn_is_fine() -> None:
    w = ProviderWatch(stt_miss_speech_s=1.5)
    w.on_speech_started(1.0)
    w.on_speech_stopped(1.4)  # a cough
    assert w.on_user_turn_stopped(6.0) is False and w.tick(6.0) is None
    w.on_speech_started(10.0)
    w.on_speech_stopped(13.0)
    w.on_transcript()
    assert w.on_user_turn_stopped(13.5) is True and w.tick(13.5) is None


def test_watch_an_stt_error_then_an_unheard_turn_fails_at_once() -> None:
    w = ProviderWatch()
    w.on_stt_error()
    w.on_speech_started(1.0)
    w.on_speech_stopped(1.6)
    w.on_user_turn_stopped(6.6)
    assert w.tick(6.6) == "stt_error"


def test_watch_speech_outside_a_turn_does_not_count() -> None:
    w = ProviderWatch(stt_miss_speech_s=1.5)
    w.on_speech_started(1.0)
    w.on_speech_stopped(2.2)  # never became a turn
    w.on_user_turn_started()
    w.on_speech_started(5.0)
    w.on_speech_stopped(5.5)
    w.on_user_turn_stopped(10.0)
    assert w.tick(10.0) is None


def test_watch_words_are_owed_until_they_are_transcribed() -> None:
    w = ProviderWatch()
    assert not w.words_owed(0.5)
    w.on_speech_started(1.0)
    assert w.words_owed(1.5)
    w.on_speech_stopped(2.0)
    assert w.words_owed(2.1)
    w.on_speech_started(2.5)
    w.on_transcript()  # of the first part
    assert w.words_owed(2.6)
    w.on_speech_stopped(3.0)
    assert w.words_owed(3.1)
    w.on_transcript()
    assert not w.words_owed(3.2)


def test_watch_a_cough_owes_words_for_a_moment_only() -> None:
    w = ProviderWatch()
    w.on_speech_started(1.0)
    w.on_speech_stopped(1.3)
    assert w.words_owed(4.2) and not w.words_owed(4.4)


def test_watch_llm_first_token_timeout() -> None:
    w = ProviderWatch(llm_first_token_s=8)
    w.on_llm_started(10)
    assert w.tick(17.9) is None
    assert w.tick(18.0) == "llm_timeout"


def test_watch_llm_output_or_an_interruption_disarms_it() -> None:
    w = ProviderWatch(llm_first_token_s=8)
    w.on_llm_started(10)
    w.on_llm_output()
    assert w.tick(30) is None
    w.on_llm_started(40)
    w.on_interrupted()
    assert w.tick(60) is None
    w.on_llm_error()
    assert w.tick(60) == "llm_error"
