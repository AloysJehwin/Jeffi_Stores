"""The changes they ask for on a call (work.py): the lines while one is made, its outcome, and the turns that get no reply."""

import time
from types import SimpleNamespace
from typing import Any

import pytest
from test_pipeline import FakeTTS, runtime, say_something, seen

from voice_service import phrases
from voice_service import pipeline as pl
from voice_service.config import Settings
from voice_service.work import FIRST_S, LONG_S, MAX_LINES, NEXT_S, TOLD_S, Change, Say, Work, parse, small_words


def change(event: str, cid: str = "ch-1", **kw: Any) -> Change:
    c = parse({"event": f"change_{event}", "changeId": cid, **kw})
    assert c is not None
    return c


def started(language: str = "en", at: float = 0.0, what: str = "photo", **kw: Any) -> Work:
    """One change asked for and being made since `at`."""
    w = Work(language)
    w.on(change("requested", what=what, **kw), at)
    w.on(change("started", seconds=20), at)
    return w


def talk(w: Work, start: float, end: float, step: float = 0.25) -> list[tuple[float, Say]]:
    """Ticks from `start` to `end`, both sides quiet but for what it says, each line over as soon as it is said."""
    out, last, now = [], start, start
    while now <= end:
        say = w.tick(now, now - last)
        if say:
            out.append((now, say))
            last = now
        now = round(now + step, 4)
    return out


# ── the lines while a change is made ──


def test_a_line_comes_after_a_pause_and_the_next_ones_later() -> None:
    said = talk(started(), 0, 30)
    assert [t for t, _ in said] == [FIRST_S, FIRST_S + NEXT_S, FIRST_S + 2 * NEXT_S]
    assert said[0][1].text == "I'm working on the photo now." and {s.kind for _, s in said} == {"progress"}


def test_no_line_twice_in_a_call_and_at_most_three_about_one_change() -> None:
    w = started()
    first = [s.text for _, s in talk(w, 0, 30)]
    assert len(first) == MAX_LINES == len(set(first))
    assert not any("done" in t.lower() or "page" in t for t in first)  # never done before it is
    w.on(change("applied"), 31)
    w.on(change("requested", "ch-2", what="photo"), 31)
    w.on(change("started", "ch-2"), 31)
    rest = talk(w, 31, 60)
    assert [s.kind for _, s in rest] == ["applied", "progress", "progress"]  # and none left for a third about it
    assert rest[1][1].text == "And now the photo, give me a few seconds."
    every = first + [s.text for _, s in rest]
    assert len(every) == len(set(every))


def test_a_change_that_usually_takes_longer_is_promised_no_few_seconds() -> None:
    w = Work("en")
    w.on(change("requested", what="text", label="opening hours"), 0)
    w.on(change("started", seconds=40), 0)
    said = [s.text for _, s in talk(w, 0, 30)]
    assert said == ["I'm working on the opening hours now.", "Still on the opening hours, bear with me a moment."]
    assert not any("second" in t for t in said)


def test_its_done_line_comes_only_once_it_is_on_their_page() -> None:
    w = started()
    w.on(change("started", seconds=20), 1)  # twice
    assert {s.kind for _, s in talk(w, 0, 30)} == {"progress"}
    w.on(change("applied", took=31), 31)
    assert w.tick(31.5, TOLD_S / 2) is None  # not right over the end of what was said
    say = w.tick(32, TOLD_S)
    assert say is not None and say.kind == "applied" and not say.end
    assert say.text == "Done with the photo, it's on your page. Look whenever you can."
    assert not w.open and w.tick(40, 9) is None


def test_part_of_it_is_told_as_part() -> None:
    w = started()
    w.on(change("applied", partly=True), 10)
    say = w.tick(11, 1)
    assert say is not None and say.kind == "partly" and say.text == "I could only do part of the photo; that part's on your page."


def test_a_failure_with_a_reason_goes_to_the_model_to_tell_in_its_words() -> None:
    w = started(asked="put my new photo on top")
    w.on(change("failed", reason="the photo they sent is too small"), 10)
    say = w.tick(11, 1)
    assert say is not None and say.nudge and say.kind == "failed"
    assert "could not be made: the photo they sent is too small" in say.text and 'they said: "put my new photo on top"' in say.text


def test_a_failure_without_a_reason_has_its_own_line() -> None:
    w = started("hi")
    w.on(change("failed"), 10)
    say = w.tick(11, 1)
    hi = phrases.catalog("hi")
    assert say is not None and not say.nudge and say.text == hi["work.failed"].replace("{thing}", hi["work.thing.photo"])


def test_a_change_open_too_long_comes_on_whatsapp_and_the_call_ends() -> None:
    w = started()
    said = talk(w, 0, LONG_S + 2)
    assert [s.kind for _, s in said] == ["progress"] * MAX_LINES + ["longer"]
    assert said[-1][0] == LONG_S and said[-1][1].end and not said[-1][1].nudge
    assert said[-1][1].text == "This needs a bit longer, I'll WhatsApp you the finished page. Thanks, bye!"
    assert w.handed_over and w.tick(60, 20) is None
    w.on(change("applied"), 61)
    told = w.tick(62, 1)  # should the call still be on
    assert told is not None and told.kind == "applied"


def test_a_change_never_started_counts_from_when_it_was_asked() -> None:
    w = Work("en")
    w.on(change("requested", what="text", label="opening hours"), 0)
    said = talk(w, 0, LONG_S)
    assert said[0][1].text == "I'm working on the opening hours now." and said[-1][1].kind == "longer"


# ── events as they come ──


def test_events_twice_or_out_of_order_keep_each_change_once_and_never_go_back() -> None:
    w = Work("en")
    assert w.on(change("started", what="text", label="opening hours"), 0)  # its request comes after it
    assert not w.on(change("requested", what="text"), 1)
    assert w.wishes["ch-1"].state == "working" and w.wishes["ch-1"].started == 0
    assert w.on(change("applied"), 5)
    assert not w.on(change("started"), 6) and not w.on(change("failed", reason="late"), 6)
    assert w.wishes["ch-1"].state == "applied" and w.wishes["ch-1"].reason is None
    assert not w.on(change("applied", "ch-9"), 7)  # never heard of: opens nothing, closes nothing
    assert not w.on(change("requested", "ch-9"), 8)  # nor when its request comes late
    assert not w.open and [x.id for x in w.wishes.values() if x.heard] == ["ch-1"]
    told = w.tick(10, 2)
    assert told is not None and told.kind == "applied" and w.tick(11, 2) is None


def test_the_model_reads_the_changes_in_order_with_where_each_stands() -> None:
    w = Work("en")
    w.on(change("requested", what="photo", asked="a brighter photo on top"), 0)
    w.on(change("started", seconds=20), 0)
    w.on(change("requested", "ch-2", what="text", label="opening hours"), 1)
    note = w.note()
    assert note.index("the photo") < note.index("the opening hours")
    assert 'the photo (they said: "a brighter photo on top"): being made now, usually about 20 s' in note
    assert "the opening hours: asked for, not started yet" in note
    w.on(change("failed", "ch-2", reason="no hours were given"), 2)
    assert "the opening hours: could not be made (no hours were given)" in w.note()


def test_a_change_is_read_strictly_where_it_must_and_leniently_elsewhere() -> None:
    assert parse({"event": "change_requested", "changeId": "ch-1", "what": "banner", "label": "Opening hours.", "seconds": True}) == Change(
        "change_requested", "ch-1", label="Opening hours"
    )
    c = parse({"event": "change_started", "changeId": " ch-2 ", "seconds": 20, "partly": "yes"})
    assert c is not None and (c.id, c.seconds, c.partly) == ("ch-2", 20.0, False)
    for bad in ({"event": "change_done", "changeId": "ch-1"}, {"event": "change_applied", "changeId": ""}, {"event": "change_applied"},
                {"event": "change_applied", "changeId": 5}, "change_applied", None):
        assert parse(bad) is None, bad


# ── the call's language ──


def test_other_languages_name_the_kind_of_change_and_never_the_english_label() -> None:
    hi = phrases.catalog("hi")
    say = started("hi", what="text", label="opening hours").tick(FIRST_S, FIRST_S)
    assert say is not None and say.text == hi["work.now.first"].replace("{thing}", hi["work.thing.text"]) and "opening" not in say.text
    w = Work("ta")
    w.on(change("started"), 0)  # no kind given
    ta = phrases.catalog("ta")
    neutral = w.tick(FIRST_S, FIRST_S)
    assert neutral is not None and neutral.text == ta["work.now.first"].replace("{thing}", ta["work.thing.any"])


def test_every_language_has_every_line_on_the_work() -> None:
    english = {k: v for k, v in phrases.catalog("en").items() if k.startswith("work.")}
    assert len(english) == 17
    for lang in phrases.LANGUAGES:
        own = phrases._read(lang)
        assert set(english) <= set(own), lang
        assert all(("{thing}" in own[k]) is ("{thing}" in v) for k, v in english.items()), lang


# ── small words ──


@pytest.mark.parametrize("words", [
    "Okay.", "ok ok", "Hmm.", "Mm-hmm", "Uh-huh.", "Ji.", "Haan ji, accha", "[laughter]", "Haha", "...",
    "ठीक है", "हाँ जी", "சரி", "சரிங்க", "సరే", "ಸರಿ", "ശരി", "আচ্ছা", "સારું",
])
def test_listening_sounds_are_small_words(words: str) -> None:
    assert small_words(words)


@pytest.mark.parametrize("words", [
    "Yes, do that.", "Go ahead please", "Sure, carry on", "Haan kar do", "Do it.", "Please do.", "Yes please.", "Go on.",
    "Okay, go ahead",
    # hi, ta, te, kn, ml, mr, bn, gu: in their own script, then romanised
    "हाँ, कर दो", "Kar dijiye", "சரி, பண்ணுங்க", "Seri pannunga", "సరే, చేయండి", "Cheyyandi", "ಸರಿ, ಮಾಡಿ", "Maadi",
    "ശരി, ചെയ്തോളൂ", "Cheytholu", "हो, करा", "Karun taka", "আচ্ছা, করে দিন", "Kore din", "સારું, કરી દો", "Kari do",
])
def test_a_go_ahead_is_never_small_words(words: str) -> None:
    assert not small_words(words)


@pytest.mark.parametrize("words", [
    "Okay?", "No.", "Stop.", "Wait, wait", "Who is this?", "How much is it", "Okay, but make the logo bigger", "Bye.",
    "Thank you.", "Five", "Do it tomorrow", "नहीं", "रुको",
])
def test_what_matters_is_not_small_words(words: str) -> None:
    assert not small_words(words)


# ── on the call ──


async def test_a_line_on_the_work_fills_the_quiet_and_none_comes_while_anyone_speaks(settings: Settings) -> None:
    from pipecat.frames.frames import TTSSpeakFrame

    rt = runtime(settings, language="en")
    rt.tts = FakeTTS()
    now = time.monotonic()
    rt.turn.start(now)
    rt.on_change(change("requested", what="photo"))
    rt.on_change(change("started", seconds=20))
    rt.turn.user_speaking = True
    await pl.work_step(rt, now + FIRST_S + 1)
    rt.turn.user_speaking, rt.turn.bot_speaking = False, True
    await pl.work_step(rt, now + FIRST_S + 1)
    assert rt.tts.frames == []
    rt.turn.bot_speaking = False
    await pl.work_step(rt, now + FIRST_S + 1)
    f = rt.tts.frames[-1]
    assert isinstance(f, TTSSpeakFrame) and f.text == "I'm working on the photo now." and f.append_to_context is True
    assert rt.turn.filler_pending  # its audio is no reply to them
    await pl.work_step(rt, now + FIRST_S + 2)
    assert len(rt.tts.frames) == 1  # nothing more before it has played


async def test_the_model_reads_where_the_changes_stand_without_being_run(settings: Settings) -> None:
    from pipecat.frames.frames import LLMMessagesAppendFrame

    rt = runtime(settings, language="en")
    now = time.monotonic()
    rt.turn.start(now)
    rt.on_change(change("requested", what="photo"))
    await pl.work_step(rt, now)
    m = rt.worker.frames[-1]
    assert isinstance(m, LLMMessagesAppendFrame) and m.run_llm is False and m.messages[0]["role"] == "developer"
    assert "the photo: asked for, not started yet" in m.messages[0]["content"]
    rt.on_change(change("requested", what="photo"))  # again
    await pl.work_step(rt, now + 1)
    assert len(rt.worker.frames) == 1 and [i["step"] for i in rt.activity] == ["change_requested"]


async def test_their_silence_while_a_change_is_made_brings_no_check_in(settings: Settings) -> None:
    rt = runtime(settings, language="en")
    rt.tts = FakeTTS()
    rt.greeting.finished_at = 0.0
    now = time.monotonic()
    rt.turn.start(now - 30)  # longer than the session's silence
    rt.on_change(change("started", what="photo"))
    await pl.tick(rt, now)
    notes = [f.messages[0]["content"] for f in rt.worker.frames if hasattr(f, "messages")]
    assert pl.CHECK_IN_NOTE not in notes and rt.turn.work_open and rt.turn.check_ins == 0
    assert [f.text for f in rt.tts.frames] == ["I'm working on the photo now."]


async def test_a_change_that_takes_too_long_is_handed_over_and_the_call_ends_politely(settings: Settings) -> None:
    rt = runtime(settings, language="en")
    rt.tts = FakeTTS()
    rt.greeting.finished_at = 0.0
    rt.on_change(change("started"))
    now = time.monotonic()
    rt.turn.start(now + LONG_S - 2)
    assert await pl.tick(rt, now + LONG_S + 1) is False
    assert rt.tts.frames[-1].text == phrases.catalog("en")["work.longer"]
    assert rt.end is not None and rt.end.reason == "work_slow" and rt.turn.ending and not rt.turn.work_open
    pl.mark_ending(rt, rt.end.reason)
    assert (rt.call.hangup_by, rt.call.end_reason) == ("agent", "work_slow")


async def test_a_failure_is_told_in_the_models_own_words(settings: Settings) -> None:
    rt = runtime(settings, language="ta")
    rt.tts = FakeTTS()
    now = time.monotonic()
    rt.turn.start(now)
    rt.on_change(change("started", what="photo"))
    rt.on_change(change("failed", reason="the picture could not be read"))
    await pl.work_step(rt, now + 2)
    note, told = rt.worker.frames[-2:]
    assert note.run_llm is False and told.run_llm is True and "the picture could not be read" in told.messages[0]["content"]
    assert rt.tts.frames == [] and rt.asking


async def test_okay_while_a_change_is_made_gets_no_reply_and_the_work_goes_on(settings: Settings) -> None:
    from pipecat.frames.frames import LLMContextUserTurnFrame, UserStartedSpeakingFrame, UserStoppedSpeakingFrame
    from pipecat.processors.aggregators.llm_context import LLMContext

    rt = runtime(settings, language="en")
    rt.greeting.finished_at = 0.0
    rt.on_change(change("started", what="photo"))
    ours = {"role": "assistant", "content": "I'm working on the photo now."}
    context = LLMContext(messages=[ours, {"role": "user", "content": "Okay."}])  # type: ignore[list-item]
    turn = LLMContextUserTurnFrame(text="Okay.", timestamp="2026-12-29T10:00:00.000Z")
    await seen(rt, UserStartedSpeakingFrame())
    await say_something(rt, "Okay.")
    await seen(rt, turn, UserStoppedSpeakingFrame())
    assert rt.quiet and rt.turn.awaiting_reply_since is None  # no reply owed, so no filler or apology either
    assert pl.drop_quiet_run(rt, context, turn) is True
    assert context.messages == [ours] and rt.work.open and rt.work.wishes["ch-1"].state == "working"


async def test_a_question_while_a_change_is_made_is_answered_and_the_work_stays_open(settings: Settings) -> None:
    from pipecat.frames.frames import LLMContextUserTurnFrame, UserStartedSpeakingFrame, UserStoppedSpeakingFrame
    from pipecat.processors.aggregators.llm_context import LLMContext

    rt = runtime(settings, language="en")
    rt.greeting.finished_at = 0.0
    rt.on_change(change("started", what="photo"))
    context = LLMContext(messages=[{"role": "user", "content": "How long will it take?"}])  # type: ignore[list-item]
    turn = LLMContextUserTurnFrame(text="How long will it take?", timestamp="2026-12-29T10:00:00.000Z")
    await seen(rt, UserStartedSpeakingFrame())
    await say_something(rt, "How long will it take?")
    await seen(rt, turn, UserStoppedSpeakingFrame())
    assert not rt.quiet and rt.turn.awaiting_reply_since is not None
    assert pl.drop_quiet_run(rt, context, turn) is False and len(context.messages) == 1 and rt.work.open


@pytest.mark.parametrize(("before", "quiet"), [("our line", True), ("their reply", False), ("a question", False), ("a reply owed", False)])
async def test_okay_is_answered_when_it_cuts_a_reply_off_or_answers_a_question(settings: Settings, before: str, quiet: bool) -> None:
    from pipecat.frames.frames import (
        BotStartedSpeakingFrame,
        BotStoppedSpeakingFrame,
        LLMFullResponseEndFrame,
        LLMFullResponseStartFrame,
        LLMTextFrame,
        UserStartedSpeakingFrame,
    )

    rt = runtime(settings, language="en")
    rt.llm = object()
    rt.on_change(change("started"))
    if before == "a question":
        reply = LLMTextFrame(text="Shall I make the logo bigger too?")
        await seen(rt, LLMFullResponseStartFrame(), reply, LLMFullResponseEndFrame(), source=rt.llm)
        await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame())
    elif before == "a reply owed":
        rt.turn.awaiting_reply_since = time.monotonic()
    else:
        rt.turn.bot_speaking, rt.turn.filler_speaking = True, before == "our line"
    await seen(rt, UserStartedSpeakingFrame())
    assert rt.keeps_quiet("Okay.", ("t1", "Okay.")) is quiet


async def test_a_go_ahead_to_an_offer_that_asks_nothing_is_answered(settings: Settings) -> None:
    from pipecat.frames.frames import (
        BotStartedSpeakingFrame,
        BotStoppedSpeakingFrame,
        LLMFullResponseEndFrame,
        LLMFullResponseStartFrame,
        LLMTextFrame,
        UserStartedSpeakingFrame,
    )

    rt = runtime(settings, language="en")
    rt.llm = object()
    rt.on_change(change("started"))
    offer = LLMTextFrame(text="I can also put your opening hours on.")
    await seen(rt, LLMFullResponseStartFrame(), offer, LLMFullResponseEndFrame(), source=rt.llm)
    await seen(rt, BotStartedSpeakingFrame(), BotStoppedSpeakingFrame())
    await seen(rt, UserStartedSpeakingFrame())
    assert not rt.asked and not rt.cut_reply
    assert rt.keeps_quiet("Okay.", ("t1", "Okay."))  # a listening sound still gets none
    assert not rt.keeps_quiet("Yes, do that.", ("t2", "Yes, do that."))


async def test_a_noise_over_a_line_on_the_work_is_not_asked_to_repeat(settings: Settings) -> None:
    from pipecat.processors.aggregators.llm_context import LLMContext
    from pipecat.turns.empty_user_turn import EmptyUserTurnConfig

    rt = runtime(settings, language="en")
    rt.turn_params = SimpleNamespace(empty_user_turn=EmptyUserTurnConfig())
    repeat = rt.turn_params.empty_user_turn.interrupted_prompt
    rt.on_change(change("started"))
    asked = {"role": "user", "content": "Change the photo."}
    context = LLMContext(messages=[asked, {"role": "developer", "content": repeat}])  # type: ignore[list-item]
    assert pl.drop_quiet_run(rt, context, None) is True and context.messages == [asked]
    other = LLMContext(messages=[{"role": "developer", "content": pl.CHECK_IN_NOTE}])  # type: ignore[list-item]
    assert pl.drop_quiet_run(rt, other, None) is False
    rt.cut_reply = True  # it cut the model's reply off: the model goes on
    context.add_message({"role": "developer", "content": repeat})  # type: ignore[arg-type]
    assert pl.drop_quiet_run(rt, context, None) is False


async def test_live_says_the_lines_through_the_model_and_keeps_its_own_turn_taking(settings: Settings) -> None:
    class Live:
        responding = False

        def __init__(self) -> None:
            self.said: list[str] = []

        async def speak(self, text: str, interruptible: bool = True) -> bool:
            self.said.append(text)
            return True

    rt = runtime(settings, language="en")
    rt.live = Live()
    now = time.monotonic()
    rt.turn.start(now)
    rt.on_change(change("started", what="photo"))
    await pl.work_step(rt, now + FIRST_S)
    assert rt.live.said == ["I'm working on the photo now."] and rt.worker.frames == []  # a note would be answered
    assert not rt.keeps_quiet("Okay.", ("t1", "Okay."))
