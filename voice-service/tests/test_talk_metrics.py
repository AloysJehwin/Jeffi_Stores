"""Conversation timing from bot and caller speech, fed explicit times: no pipeline."""

from typing import Any

import numpy as np
import pytest

from voice_service.talk_metrics import AnswerClock, TalkMetrics, percentile


def fed(bot: tuple[tuple[float, float], ...] = (), caller: tuple[tuple[float, float], ...] = ()) -> TalkMetrics:
    m = TalkMetrics()
    for start, stop in bot:
        m.bot_started(start)
        m.bot_stopped(stop)
    for start, stop in caller:
        m.caller_started(start)
        m.caller_stopped(stop)
    return m


def report(m: TalkMetrics, end: float | None = None, hello_end: float | None = None) -> dict[str, Any]:
    r = m.report(end, hello_end)
    assert r is not None
    return r


def test_nothing_heard_reports_nothing() -> None:
    m = TalkMetrics()
    assert m.report() is None
    m.bot_stopped(3.0)  # a stop with nothing open
    m.caller_stopped(4.0)
    assert m.report(end=5.0) is None


def test_talk_is_the_sum_of_each_sides_spans() -> None:
    m = TalkMetrics()
    m.bot_started(0.0)
    m.bot_started(0.2)  # the frame goes both ways: a repeat is ignored
    m.bot_stopped(2.5)
    m.bot_stopped(2.6)
    m.caller_started(3.0)
    m.caller_stopped(4.25)
    m.bot_started(5.0)
    m.bot_stopped(6.5)
    r = report(m)
    assert (r["agentTalkMs"], r["callerTalkMs"], r["replyCount"], r["replyP50Ms"]) == (4000, 1250, 1, 750)
    m.caller_started(7.0)
    assert report(m)["callerTalkMs"] == 1250  # still open and no end: left out
    assert report(m, end=8.0)["callerTalkMs"] == 2250  # the call stopped while they spoke


def test_a_monologue_runs_across_bot_segments_until_the_caller_speaks() -> None:
    r = report(fed(bot=((0.0, 3.0), (3.5, 8.0), (12.0, 13.0)), caller=((10.0, 11.0),)))
    assert r["longestMonologueMs"] == 8000
    # Cut in on: the stretch ends where they started speaking.
    assert report(fed(bot=((0.0, 20.0),), caller=((15.0, 18.0),)))["longestMonologueMs"] == 15000


def test_reply_gaps_time_the_agent_answering_the_caller() -> None:
    bot = ((0.0, 2.0), (4.4, 6.0), (8.6, 10.0), (12.8, 14.0), (17.0, 18.0), (22.0, 23.0), (24.0, 25.0), (60.0, 61.0))
    # Gaps of 0.4, 0.6, 0.8, 1 and 2 s; a backchannel inside a bot line owes no reply, and 33 s is not one.
    caller = ((3.0, 4.0), (7.0, 8.0), (11.0, 12.0), (15.0, 16.0), (19.0, 20.0), (22.3, 22.6), (26.0, 27.0))
    r = report(fed(bot, caller))
    assert (r["replyCount"], r["replyP50Ms"], r["replyP90Ms"], r["overTalks"]) == (5, 800, 1600, 0)


def test_the_agent_starting_over_the_caller_is_an_overtalk_from_300_ms() -> None:
    r = report(fed(bot=((1.5, 4.0), (10.0, 12.0)), caller=((0.0, 2.0), (9.0, 10.2))))
    assert (r["overTalks"], r["replyCount"]) == (1, 0)  # 0.5 s counts, 0.2 s doesn't; neither is a reply
    m = TalkMetrics()
    m.bot_started(5.0)
    m.caller_started(4.8)  # the VAD's start, back-dated, arrives after the bot began
    m.caller_stopped(6.0)
    m.bot_stopped(7.0)
    assert report(m)["overTalks"] == 1


def test_the_greeting_is_timed_from_the_pick_up_and_from_their_hello() -> None:
    m = fed(bot=((11.7, 15.0), (16.0, 17.0)))
    m.picked_up_at = 10.0
    m.greeting_started(11.7)
    m.greeting_started(16.0)  # the bot speaks again: not the greeting
    r = report(m, hello_end=10.9)
    assert (r["greetingDelayMs"], r["helloReplyMs"]) == (1700, 800)


@pytest.mark.parametrize("hello_end", [None, 12.5], ids=["silent", "talked over"])
def test_no_hello_before_the_greeting_means_no_reply_time(hello_end: float | None) -> None:
    m = fed(bot=((11.7, 15.0),))
    m.picked_up_at = 11.0
    m.greeting_started(11.7)
    r = report(m, hello_end=hello_end)
    assert (r["greetingDelayMs"], r["helloReplyMs"]) == (700, None)


def test_a_call_that_never_got_its_greeting_has_neither_time() -> None:
    m = fed(caller=((10.2, 10.9),))
    m.picked_up_at = 10.0
    r = report(m, hello_end=10.9)
    assert (r["greetingDelayMs"], r["helloReplyMs"]) == (None, None)


def test_percentiles_interpolate_like_numpy() -> None:
    xs = [0.31, 0.45, 0.52, 0.8, 1.2, 2.75, 3.1]
    for p in (50, 90):
        assert percentile(xs, p) == pytest.approx(float(np.percentile(xs, p)))
    assert percentile([0.7], 90) == 0.7


def test_the_wait_for_an_answer_is_split_into_hearing_thinking_and_speaking() -> None:
    c = AnswerClock()
    c.caller_stopped(9.0)  # a pause in the middle of what they say
    c.caller_started()
    c.caller_stopped(10.0)
    c.worded(10.1)  # of a reply to something else
    c.turn_over(10.33)
    c.worded(10.9)
    c.worded(11.0)
    assert c.answered(11.05) == {"waitMs": 1050, "hearMs": 330, "thinkMs": 570, "voiceMs": 150}
    assert c.answered(14.0) is None  # a second line of ours answers nothing
    c.caller_stopped(20.0)
    c.turn_over(20.3)
    c.sounded(20.4)  # a short word
    c.sounded(22.0)
    c.worded(21.0)
    assert (c.answered(21.3) or {})["soundMs"] == 400
    c.caller_stopped(30.0)
    c.turn_over(30.3)
    c.worded(31.0)
    assert "soundMs" not in (c.answered(31.2) or {})


def test_a_line_that_is_no_answer_has_no_wait() -> None:
    c = AnswerClock()
    assert c.answered(5.0) is None
    c.caller_stopped(10.0)
    c.turn_over(10.33)
    assert c.answered(24.0) is None  # the check-in after a silence: the model wrote nothing for them
