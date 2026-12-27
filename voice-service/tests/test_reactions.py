"""The short word they hear the moment they have finished, while the model still thinks (reactions.py)."""

from __future__ import annotations

import asyncio
import json
from array import array
from collections.abc import Iterator
from dataclasses import replace
from types import SimpleNamespace as NS
from typing import Any

import pytest
from conftest import FakeController, make_session
from test_greeting import PCM, Provider, ring, until
from test_greeting_call import made_for_real, mute_services, no_models, service  # noqa: F401  (fixtures)
from test_whole_call import ASKS, REPLY, Talk, on_the_line, on_their_side, talk  # noqa: F401  (a fixture)

from voice_service import reactions
from voice_service.config import Settings
from voice_service.greeting import ReadyAudio
from voice_service.reaction_words import WORDS
from voice_service.reactions import Reactions

WORD = (b"\x20\x0f" * 10 + b"\xe0\xf0" * 10) * 40  # what they sound like in a whole call


@pytest.fixture(autouse=True)
def nothing_made(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(reactions, "_made", {})
    yield


def words(lang: str = "ta") -> Reactions:
    return Reactions(made={k: [ReadyAudio(w, "sarvam", PCM) for w in own] for k, own in WORDS[lang]._asdict().items()}, language=lang)


def test_a_word_fits_what_they_said_and_is_not_the_last_one() -> None:
    own = words()
    told = [own.pick("காலைல ஒன்பது மணிக்கு open பண்ணுவோம்.").text for _ in range(8)]  # type: ignore[union-attr]
    assert set(told) == set(WORDS["ta"].told) and all(a != b for a, b in zip(told, told[1:], strict=False))
    assert own.pick("எவ்ளோ ஆகும்?").text == WORDS["ta"].cost[0]  # type: ignore[union-attr]


def test_the_way_into_the_offer_and_how_are_you_are_said_once() -> None:
    own, tell_me, how_are_you = words(), "சொல்லுங்க, என்ன விஷயம்?", "நீங்க எப்படி இருக்கீங்க?"
    assert own.pick(tell_me).text == WORDS["ta"].lead[0]  # type: ignore[union-attr]
    assert own.pick(tell_me).text in WORDS["ta"].asked  # type: ignore[union-attr]
    assert own.pick(how_are_you).text == WORDS["ta"].well[0]  # type: ignore[union-attr]
    assert own.pick(how_are_you) is None


def test_a_later_go_on_is_no_way_into_the_offer() -> None:
    own = words()
    for said in ("நல்லா இருக்கேன், நீங்க?", "Website-ஆ?"):
        own.pick(said)
    assert own.pick("சரி, சொல்லுங்க.").text not in WORDS["ta"].lead  # type: ignore[union-attr]


@pytest.mark.parametrize(
    ("said", "word", "has", "has_not"),
    [
        ("We make sweets.", "Oh,", ('say "Oh"', "one question at most"), ("goodbye",)),
        ("We make sweets.", "", ("one question at most",), ("They have just heard", "goodbye")),
        ("Okay, I have to go.", "Okay,", ('say "Okay"', "one short goodbye"), ("one question at most",)),
    ],
)
def test_what_claude_reads_last(said: str, word: str, has: tuple[str, ...], has_not: tuple[str, ...]) -> None:
    turns = [{"role": "agent", "text": "What do you make?"}, {"role": "user", "text": said}]
    rt = NS(greeting=NS(reactions=Reactions(unwritten=word)), transcript=NS(turns=turns), session=NS(language="en"))
    line = reactions.reminder(rt)
    assert all(t in line for t in has) and not any(t in line for t in has_not)


@pytest.mark.parametrize(("tool", "spoken"), [("addDetails", "People must be coming by all day!"), ("saveOrder", "Near the bus stand. People must be coming by all day!")])
def test_only_a_chat_leaves_out_what_they_said(tool: str, spoken: str) -> None:
    turns = [{"role": "agent", "text": "Where is it?"}, {"role": "user", "text": "Near the bus stand."}]
    rt = NS(greeting=NS(reactions=Reactions(unwritten="Oh,")), transcript=NS(turns=turns), session=NS(language="en", tools=[{"name": tool}]))
    o = reactions.opening(rt)
    assert o.feed("Near the bus stand. People must be coming by all day!") + o.end() == spoken


def test_two_kinds_of_word_do_not_repeat_each_other() -> None:
    own = words()
    own.last = WORDS["ta"].agreed[0]
    assert own.pick("சரி, அனுப்புங்க.").text == WORDS["ta"].agreed[1]  # type: ignore[union-attr]


@pytest.mark.parametrize("said", ["", "Hello?", "ஹலோ", "யாரு பேசுறது?", "Okay, bye."])
def test_a_person_says_none_to_these(said: str) -> None:
    assert words().pick(said) is None


def test_none_is_said_before_it_is_made() -> None:
    assert Reactions().pick("We make sweets.") is None


def test_a_word_loses_the_silence_around_it() -> None:
    quiet, loud = array("h", [3] * 4000), array("h", [9000, -9000] * 800)
    cut = array("h", reactions.trimmed((quiet + loud + quiet).tobytes()))
    assert len(loud) < len(cut) < len(loud) + 1400 and max(cut[:200]) == 9000
    assert reactions.trimmed(quiet.tobytes()) == quiet.tobytes()


def test_the_model_is_told_that_the_line_reacts(settings: Settings) -> None:
    s = replace(settings, reactions=True)
    assert "சரிங்க" in reactions.note(make_session(language="ta"), s)
    assert reactions.note(make_session(language="ta"), settings) == ""  # switched off
    assert reactions.note(make_session(language="ta", voiceEngine={"kind": "gemini_live"}), s) == ""  # it hears them itself


async def test_they_are_made_behind_the_greeting_and_once_for_every_call(settings: Settings) -> None:
    s = replace(settings, reactions=True)
    first, second = Provider(), Provider()
    g = ring(s, first)
    await until(lambda: g.reactions._making.done())
    said = [json.loads(r.content)["text"] for r in first.asked]
    assert said[0] == make_session().greeting and sorted(said[1:]) == sorted({w for own in WORDS["hi"] for w in own})
    assert g.call is not None and g.call.usage["tts"]["chars"] == sum(map(len, said))
    g = ring(s, second)
    await until(lambda: g.reactions._making.done())
    assert len(second.asked) == 1 and {k: len(v) for k, v in g.reactions.made.items()} == {k: len(v) for k, v in WORDS["hi"]._asdict().items()}


async def test_a_word_that_cannot_be_made_costs_the_call_nothing(settings: Settings) -> None:
    g = ring(replace(settings, reactions=True), Provider(ConnectionError("down")))
    await until(lambda: g.reactions._making.done())
    assert not any(g.reactions.made.values()) and g.reactions.pick("हम मिठाई बनाते हैं।") is None


async def test_it_is_on_the_line_before_the_answer(settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk) -> None:  # noqa: F811
    from pipecat.services.anthropic.llm import AnthropicLLMService

    thinks, answer = asyncio.Event(), AnthropicLLMService._process_context

    async def slow(llm: Any, context: Any) -> None:
        await thinks.wait()
        await answer(llm, context)

    monkeypatch.setattr(AnthropicLLMService, "_process_context", slow)
    s = replace(settings, reactions=True, ws_key="wk", greeting_delay_s=0.05)
    ctl = FakeController(make_session(greeting=ASKS))
    svc = service(s, Provider(), ctl)
    async with on_the_line(s, svc, talk) as (prt, phone):
        own = prt.greeting.reactions
        await until(lambda: own._making.done())
        own.made["told"] = [ReadyAudio("अच्छा,", "sarvam", WORD)]
        await until(lambda: prt.gate.open)
        await talk.said("We make sweets.")
        await until(lambda: WORD[:320] in phone.heard)
        assert REPLY[:320] not in phone.heard and prt.turn.awaiting_reply_since is not None  # the answer is still owed
        thinks.set()
        await until(lambda: len(prt.transcript.turns) == 3)
        assert talk.asked == ["We make sweets."] and prt.turn.awaiting_reply_since is None
    assert [t["text"] for t in ctl.events[-1][2]["transcript"]] == [ASKS, "We make sweets.", "अच्छा, This is Priya."]


async def test_a_word_they_talk_over_is_finished_and_no_second_one_follows(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, talk: Talk  # noqa: F811
) -> None:
    from pipecat.services.anthropic.llm import AnthropicLLMService

    asked: list[Any] = []

    async def still_thinks(_llm: Any, context: Any) -> None:
        asked.append(context.messages[-1])
        await asyncio.Event().wait()

    monkeypatch.setattr(AnthropicLLMService, "_process_context", still_thinks)
    s = replace(settings, reactions=True, ws_key="wk", greeting_delay_s=0.05)
    async with on_the_line(s, service(s, Provider(), FakeController(make_session(greeting=ASKS))), talk) as (prt, phone):
        own = prt.greeting.reactions
        await until(lambda: own._making.done())
        own.made["told"] = [ReadyAudio(w, "sarvam", WORD * 20) for w in ("अच्छा जी,", "ओ अच्छा,")]  # 2 s each
        await until(lambda: prt.gate.open)
        await talk.said("We make sweets.")
        await until(lambda: WORD in phone.heard)
        phone.events.clear()
        await on_their_side(prt, phone, speaking=True)  # after a pause for breath
        assert WORD * 20 not in phone.heard
        await until(lambda: WORD * 20 in phone.heard)
        assert "clear" not in phone.events
        await talk.said("And savouries.")
        await on_their_side(prt, phone, speaking=False)
        await until(lambda: len(asked) == 2)
        await asyncio.sleep(0.1)
        assert own.heard == 1 and own.unwritten == "अच्छा जी,"
