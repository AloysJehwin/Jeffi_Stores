"""The short word they hear the moment they have finished, while the model still thinks (reactions.py)."""

from __future__ import annotations

import asyncio
import json
from array import array
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
from conftest import FakeController, make_session
from test_greeting import PCM, Provider, ring, until
from test_greeting_call import made_for_real, mute_services, no_models, service  # noqa: F401  (fixtures)
from test_whole_call import ASKS, REPLY, Talk, on_the_line, talk  # noqa: F401  (a fixture)

from voice_service import reactions
from voice_service.config import Settings
from voice_service.greeting import ReadyAudio
from voice_service.reactions import WORDS, Reactions

WORD = (b"\x20\x0f" * 10 + b"\xe0\xf0" * 10) * 40  # what they sound like in a whole call


@pytest.fixture(autouse=True)
def nothing_made(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(reactions, "_made", {})
    yield


def words(lang: str = "ta") -> Reactions:
    told, asked = WORDS[lang]
    return Reactions(told=[ReadyAudio(w, "sarvam", PCM) for w in told], asked=[ReadyAudio(w, "sarvam", PCM) for w in asked])


def test_a_word_fits_what_they_said_and_is_not_the_last_one() -> None:
    own = words()
    told = [own.pick("காலைல ஒன்பது மணிக்கு open பண்ணுவோம்.").text for _ in range(8)]  # type: ignore[union-attr]
    assert set(told) == set(WORDS["ta"][0]) and all(a != b for a, b in zip(told, told[1:], strict=False))
    assert {own.pick("எவ்ளோ ஆகும்?").text for _ in range(2)} == set(WORDS["ta"][1])  # type: ignore[union-attr]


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
    assert said[0] == make_session().greeting and sorted(said[1:]) == sorted(w for own in WORDS["hi"] for w in own)
    assert g.call is not None and g.call.usage["tts"]["chars"] == sum(map(len, said))
    g = ring(s, second)
    await until(lambda: g.reactions._making.done())
    assert len(second.asked) == 1 and len(g.reactions.told) == len(WORDS["hi"][0])


async def test_a_word_that_cannot_be_made_costs_the_call_nothing(settings: Settings) -> None:
    g = ring(replace(settings, reactions=True), Provider(ConnectionError("down")))
    await until(lambda: g.reactions._making.done())
    assert g.reactions.told == [] and g.reactions.pick("हम मिठाई बनाते हैं।") is None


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
        own.told = [ReadyAudio("अच्छा,", "sarvam", WORD)]
        await until(lambda: prt.gate.open)
        await talk.said("We make sweets.")
        await until(lambda: WORD[:320] in phone.heard)
        assert REPLY[:320] not in phone.heard and prt.turn.awaiting_reply_since is not None  # the answer is still owed
        thinks.set()
        await until(lambda: len(prt.transcript.turns) == 3)
        assert talk.asked == ["We make sweets."] and prt.turn.awaiting_reply_since is None
    assert [t["text"] for t in ctl.events[-1][2]["transcript"]] == [ASKS, "We make sweets.", "अच्छा, This is Priya."]
