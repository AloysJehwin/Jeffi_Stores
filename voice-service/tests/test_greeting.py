"""The greeting made while the phone rings (greeting.py): its audio from each speech provider, the moment to say it, and
whether it was the answer to what they said. The providers are faked; test_greeting_call.py and test_whole_call.py have calls."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import time
import wave
from collections.abc import Callable
from dataclasses import replace
from typing import Any

import httpx
import pytest
from conftest import make_session
from test_inbound import CALLER
from test_speech import AZ, AZURE, cfg_for

from voice_service import greeting, model
from voice_service import pipeline as pl
from voice_service.calls import Call
from voice_service.config import Settings
from voice_service.controller import Session
from voice_service.conversation import WINDOW_S
from voice_service.greeting import GIVE_UP_S, START_S, WRITTEN_S, Greeting, ReadyAudio, only_hello, says_bye, spend
from voice_service.provider_config import merge

prepare = greeting.prepare  # the real one: conftest.py replaces it while a test runs
read = Greeting._read  # that one too

GREETING = make_session().greeting
PCM = b"".join(n.to_bytes(2, "little") for n in range(2400))  # 0.3 s, no two samples alike
SARVAM_ROW = {"provider": "sarvam", "model": "bulbul:v3", "chars": len(GREETING)}
SOON = 30.0  # only a limit: the first test of a run imports Pipecat here


@pytest.fixture(autouse=True)
def no_models(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pl, "turn_models", lambda _s: ("vad", "smart-turn"))


def wav(pcm: bytes = PCM, rate: int = 8000, channels: int = 1) -> str:
    """Audio as Sarvam sends it: a WAV file in base64."""
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return base64.b64encode(out.getvalue()).decode()


class Provider:
    """Sarvam's and Azure's text-to-speech behind the service's HTTP client: PCM, unless `answer` or `hangs` says else."""

    def __init__(self, answer: httpx.Response | Exception | None = None, hangs: bool = False) -> None:
        self.answer = answer
        self.hangs = hangs
        self.asked: list[httpx.Request] = []
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))

    async def handle(self, request: httpx.Request) -> httpx.Response:
        self.asked.append(request)
        if self.hangs:
            await asyncio.Event().wait()
        if isinstance(self.answer, Exception):
            raise self.answer
        if self.answer is not None:
            return self.answer
        if "microsoft" in request.url.host:
            return httpx.Response(200, content=PCM)
        return httpx.Response(200, json={"audios": [wav()]})


async def until(ready: Callable[[], Any]) -> None:
    async with asyncio.timeout(SOON):
        while not ready():
            await asyncio.sleep(0.01)


def ring(settings: Settings, provider: Provider, cfg: Any = None, **session: Any) -> Greeting:
    """The greeting of a call that has just started ringing."""

    async def get_session() -> Session:
        return make_session(**session)

    call = Call(call_id="c1", to=CALLER, from_="", language="hi", provider="exotel")
    return prepare(call, cfg or merge(None, settings), settings, asyncio.ensure_future(get_session()), provider.http)


# ── its audio ──


async def test_sarvam_makes_it_with_the_calls_own_voice_and_settings(settings: Settings) -> None:
    provider = Provider()
    g = ring(settings, provider, speech={"tts": {"voice": "ritu", "speed": 1.3, "language": "en"}})
    assert await g.take_audio("sarvam", SOON) == ReadyAudio(GREETING, "sarvam", PCM)
    (request,) = provider.asked
    assert request.url == "https://api.sarvam.ai/text-to-speech"
    assert request.headers["api-subscription-key"] == "sarvam-test"
    assert json.loads(request.content) == {
        "text": GREETING, "target_language_code": "en-IN", "speaker": "ritu", "model": "bulbul:v3", "pace": 1.3,
        "temperature": settings.tts_temperature, "enable_preprocessing": True, "speech_sample_rate": 8000,
    }
    assert g.call is not None and g.call.usage == {"tts": SARVAM_ROW}


async def test_azure_makes_it_in_the_languages_voice(settings: Settings) -> None:
    provider = Provider()
    cfg = cfg_for(settings, {**AZURE, "speech": {"ttsProvider": "azure"}}, **AZ)
    g = ring(settings, provider, cfg, greeting="Namaste & welcome!")
    assert await g.take_audio("azure", SOON) == ReadyAudio("Namaste & welcome!", "azure", PCM)
    (request,) = provider.asked
    assert request.url == "https://centralindia.tts.speech.microsoft.com/cognitiveservices/v1"
    assert request.headers["ocp-apim-subscription-key"] == "fake-azure-key"
    assert request.headers["x-microsoft-outputformat"] == "raw-8khz-16bit-mono-pcm"
    assert b"name='hi-IN-SwaraNeural'" in request.content and b">Namaste &amp; welcome!<" in request.content
    assert g.call is not None and g.call.usage == {"tts": {"provider": "azure", "model": "*", "chars": 18}}


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(500),
        httpx.Response(200, text="busy"),
        httpx.Response(200, json={"audios": []}),
        httpx.Response(200, json={"audios": [wav(channels=2)]}),
        httpx.Response(200, json={"audios": [wav(rate=24000)]}),
        httpx.ConnectError("no route"),
    ],
    ids=["refused", "not json", "empty", "stereo", "another rate", "unreachable"],
)
async def test_a_failure_is_logged_and_leaves_it_to_be_spoken_live(
    settings: Settings, caplog: pytest.LogCaptureFixture, answer: Any
) -> None:
    with caplog.at_level(logging.INFO, logger="voice.greeting"):
        g = ring(settings, Provider(answer))
        assert await g.take_audio("sarvam", SOON) is None
    lines = [(r.levelname, r.getMessage()) for r in caplog.records if r.name == "voice.greeting"]
    assert lines == [("WARNING", "greeting not prepared, it will be spoken live")]
    assert g.call is not None and g.call.usage == {}


async def test_audio_that_is_late_is_dropped_but_counted(settings: Settings) -> None:
    provider = Provider(hangs=True)
    g = ring(settings, provider)
    await until(lambda: provider.asked)
    assert await g.take_audio("sarvam", 0.01) is None
    await until(lambda: g._voice.done())  # type: ignore[union-attr]
    assert g._voice.cancelled()  # type: ignore[union-attr]
    assert g.call is not None and g.call.usage == {"tts": SARVAM_ROW}


def test_a_failed_request_takes_back_its_own_characters_only() -> None:
    call = Call(call_id="c1", to=CALLER, from_="", language="hi", provider="exotel")
    row = {"provider": "sarvam", "model": "bulbul:v3", "chars": 0}
    spend(call, row, 40)
    call.usage = {"llm": {}, "tts": {**row}}  # the pipeline runs by now: it has its own row, with those in it
    call.usage["tts"]["chars"] += 25  # a filler
    spend(call, row, -40)
    assert call.usage["tts"]["chars"] == 25
    spend(call, row, -25)
    assert call.usage["tts"]["chars"] == 0  # still there to count in


async def test_audio_in_the_other_engines_voice_is_not_played(settings: Settings) -> None:
    assert await ring(settings, Provider()).take_audio("azure", SOON) is None


async def test_no_greeting_asks_for_nothing(settings: Settings) -> None:
    provider = Provider()
    assert await ring(settings, provider, greeting="  ").take_audio("sarvam", SOON) is None
    assert provider.asked == []


# ── the moment ──


async def test_it_waits_for_their_hello_and_a_short_pause(settings: Settings) -> None:
    s = replace(settings, greeting_delay_s=0.02, greeting_pause_s=0.05, greeting_max_wait_s=30.0, turn_silence_s=0.0)
    g = Greeting()
    g.open(time.monotonic(), s, time.monotonic())

    def speak() -> None:
        for _ in range(40):
            g.heard(True, time.monotonic())

    speak()
    turn = asyncio.ensure_future(g.my_turn())
    await asyncio.sleep(0.15)
    assert not turn.done()  # past the delay, but they are speaking
    speak()
    g.heard(False, time.monotonic())
    assert await asyncio.wait_for(turn, 5) is True
    assert g.due_at is not None and g.cue.stopped_at is not None and g.due_at >= g.cue.stopped_at + s.greeting_pause_s


async def test_what_waits_for_it_goes_on_once_it_is_heard(settings: Settings) -> None:
    g = Greeting()
    assert not g.to_come  # no line is open
    g.open(time.monotonic(), settings, time.monotonic())
    waiting = asyncio.ensure_future(g.under_way())
    await asyncio.sleep(0.01)
    assert g.to_come and not waiting.done()
    g.started(time.monotonic())
    assert await asyncio.wait_for(waiting, 5) is True and not g.to_come


async def test_what_waits_for_it_goes_on_when_it_is_heard_just_after_its_limit(settings: Settings) -> None:
    g = Greeting()
    g.open(time.monotonic(), settings, time.monotonic())
    g.queued_at = time.monotonic() - START_S
    waiting = asyncio.ensure_future(g.under_way())
    await asyncio.sleep(0.01)
    assert g.lost(time.monotonic()) and not waiting.done()  # the ticker's next step would end the call
    g.started(time.monotonic())
    assert await asyncio.wait_for(waiting, 5) is True and not g.lost(time.monotonic())


async def test_what_waits_for_it_is_told_when_it_will_not_be_heard(settings: Settings) -> None:
    g = Greeting()
    g.open(time.monotonic(), settings, time.monotonic())
    waiting = asyncio.ensure_future(g.under_way())
    await asyncio.sleep(0.01)
    g.stop()
    assert await asyncio.wait_for(waiting, 5) is False


async def test_a_call_that_ends_first_is_not_greeted(settings: Settings) -> None:
    g = Greeting()
    g.open(time.monotonic(), replace(settings, greeting_delay_s=30.0), time.monotonic())
    turn = asyncio.ensure_future(g.my_turn())
    await asyncio.sleep(0)
    g.stop()
    assert await asyncio.wait_for(turn, 5) is False


def test_one_line_says_where_the_time_went(settings: Settings, caplog: pytest.LogCaptureFixture) -> None:
    g = Greeting(call=Call(call_id="c1", to=CALLER, from_="", language="hi", provider="exotel"))
    g.open(100.0, settings, 99.7)
    for window in range(1, 19):
        g.heard(window <= 3, 100 + window * WINDOW_S)
    g.pipeline_at, g.due_at, g.source, g.made_ms = 100.05, 100.88, "ready", 640
    with caplog.at_level(logging.INFO, logger="voice.greeting"):
        g.started(100.93)
        g.started(101.0)
        g.log_timing()
    (line,) = [r for r in caplog.records if r.name == "voice.greeting"]
    assert line.getMessage() == "greeting timing"
    assert line.fields == {  # type: ignore[attr-defined]
        "callId": "c1", "pickedUpMs": -300, "pipelineStartedMs": 50, "helloEndedMs": 96, "dueMs": 880, "greetingStartedMs": 930,
        "audio": "ready", "madeMs": 640,
    }


# ── whether it was heard to its end ──


def spoken(source: str = "live") -> Greeting:
    g = Greeting(source=source, queued_at=100.0, started_at=100.4)
    g.voice_started("greeting")
    return g


def test_only_its_own_line_ends_it_or_breaks_it() -> None:
    g = spoken()
    g.voice_started("reply")
    g.voice_broke("reply")
    g.voice_ended("reply")
    assert not g.broken and not g.whole
    g.voice_ended("greeting")
    assert g.whole and not g.broken


def test_once_broken_it_is_not_whole_however_its_line_ends() -> None:
    g = spoken()
    g.voice_broke("greeting")
    g.voice_ended("greeting")
    assert g.broken and not g.whole
    early = Greeting(source="live", queued_at=100.0)
    early.voice_broke("greeting")  # told before its start is
    assert early.broken


def test_a_line_given_up_before_its_first_sound_has_not_ended() -> None:
    g = spoken()
    g.started_at = None
    g.voice_ended("greeting")
    assert not g.whole and not g.broken
    g.started_at = 103.4  # its audio came after all
    g.voice_ended("greeting")
    assert g.whole


def test_audio_made_ahead_does_not_break() -> None:
    g = spoken("ready")
    g.voice_broke("greeting")
    assert not g.broken


# ── whether it was the answer ──


def said_by(settings: Settings, *spells: tuple[bool, float]) -> Greeting:
    """The line opened at 100 s and the greeting started at 102: (a voice?, until when) as the voice detection heard it."""
    g = Greeting()
    g.open(100.0, settings, 100.0)
    at = 100.0
    for voice, until_s in spells:
        while at + WINDOW_S <= until_s:
            at += WINDOW_S
            g.heard(voice, at)
    g.queued_at, g.started_at = 101.9, 102.0
    return g


@pytest.mark.parametrize(
    ("text", "hello"),
    [("Hello?", True), ("hello, hello", True), ("ஹலோ? ஹலோ?", True), ("வணக்கம்.", True), ("हैलो।", True), ("నమస్కారం", True),
     ("ಹಲೋ", True), ("ഹലോ", True), ("হ্যালো", True), ("હેલો", True), ("हॅलो", True), ("Alo? Allo?", True), ("அலோ, ஹல்லோ", True),
     ("हैल्लो! हेल्लो", True), ("అలో, హల్లో", True), ("ಅಲೋ, ಹಲ್ಲೋ", True), ("ആലോ, ഹല്ലോ", True), ("હેલ્લો", True), ("", False),
     ("Yes", False), ("Hello, who is this?", False), ("ஹலோ, சொல்லுங்க", False), ("हाँ हैलो", False)],
)
def test_a_hello_in_every_language_and_nothing_else(text: str, hello: bool) -> None:
    assert only_hello(text) is hello


@pytest.mark.parametrize(
    ("text", "bye"),
    [("Okay, thank you, bye!", True), ("Ok sir, thanks", True), ("You too, have a nice day.", True), ("ठीक है जी, धन्यवाद।", True),
     ("बहुत बहुत शुक्रिया, थैंक यू सर", True), ("ठीक आहे, आभारी आहे", True), ("சரிங்க சார், தேங்க்யூ", True), ("ஓகே, பை பை", True),
     ("సరేనండి, థాంక్యూ", True), ("ಆಯ್ತು, ಥ್ಯಾಂಕ್ಸ್", True), ("ശരി, താങ്ക്യൂ", True), ("আচ্ছা, ঠিক আছে", True), ("સારું, આભાર", True),
     ("Thank you so much, good evening", True), ("ठीक आहे, ठेवतो", True), ("ஓகே சார், பாய்", True), ("എന്നാ ശരി", True),
     ("ઓકે, જય શ્રી કૃષ્ણ", True), ("Too much.", False), ("Evening.", False), ("എന്നാ", False), ("No thank you", False),
     ("Yes?", False), ("ஆங்", False),
     ("Okay, wait.", False), ("No.", False), ("Hello?", False), ("Sir? Sir!", False), ("Thank you, but don't call me again.", False),
     ("ठीक है, पर कितने का है?", False), ("சரி, ஒரு நிமிஷம்", False), ("సరే, ఆగండి", False), ("ಸರಿ, ಇರಿ", False),
     ("ശരി, പിന്നെ വിളിക്കൂ", False), ("ঠিক আছে, দাঁড়ান", False), ("સારું, પણ", False), ("बरं, थांबा", False), ("", False)],
)
def test_an_ok_bye_needs_no_answer_and_nothing_else(text: str, bye: bool) -> None:
    assert says_bye(text) is bye


@pytest.mark.parametrize("text", [
    "Yes?", "Hello, who's this?", "Yes, tell me.", "Haan ji, boliye", "हाँ, बोलिए।", "हेलो, कौन बोल रहा है?", "जी, बताइए",
    "ஹலோ, சொல்லுங்க", "ஆமா, யாரு பேசுறது?", "హలో, చెప్పండి", "ఎవరు మాట్లాడుతున్నారు?", "ಹಲೋ, ಯಾರು?", "ಹೌದು, ಹೇಳಿ",
    "ഹലോ, ആരാണ്?", "പറയൂ", "हॅलो, कोण बोलतंय?", "हो, बोला", "হ্যালো, কে বলছেন?", "হ্যাঁ, বলুন", "હેલો, કોણ બોલે છે?", "હા, બોલો",
])
def test_it_answers_the_ways_people_pick_up_but_not_over_it(settings: Settings, text: str) -> None:
    assert Greeting().answers(text, 101.0)  # still to come
    assert said_by(settings, (True, 101.3), (False, 103.0)).answers(text, 103.0)  # written down once it plays
    over = said_by(settings, (True, 101.0), (False, 102.6), (True, 103.4), (False, 104.0))
    assert not over.answers(text, 104.0)  # it may be the answer to its question


@pytest.mark.parametrize("text", [
    "Don't call me again.", "Hello, don't call me again.", "Yes, but later", "Hello? I'm busy", "No.",
    "Who is this? Not interested.", "Speaking. Who is this?",
    "हेलो, मुझे दोबारा कॉल मत करना।", "जी नहीं", "बाद में बोलिए", "ஹலோ, இனிமே எனக்கு கால் பண்ணாதீங்க",
    "வேண்டாம்", "హలో, వద్దు", "ಬೇಡ", "ഹലോ, വേണ്ട", "नको", "হ্যালো, না", "હા, ના",
])
def test_other_words_are_the_models_to_answer(settings: Settings, text: str) -> None:
    assert not Greeting().answers(text, 101.0)
    assert not said_by(settings, (True, 101.3), (False, 103.0)).answers(text, 103.0)


def test_it_answers_how_they_picked_up_before_it_began(settings: Settings) -> None:
    waiting = Greeting()
    assert waiting.answers("Who is this?", 101.0)  # still to come
    g = said_by(settings, (False, 100.2), (True, 101.3), (False, 104.0))
    assert g.answers("Hello, who is this?", 103.4)  # written down once it plays
    assert not said_by(settings, (True, 101.3), (False, 107.0)).answers("Yes, tell me", 102.0 + WRITTEN_S + 0.1)  # too late to be that
    assert not said_by(settings, (True, 101.3), (False, 103.0), (True, 103.6)).answers("Hello, yes, tell me", 104.0)  # they went on
    assert not said_by(settings, (False, 104.0)).answers("Yes", 104.0)  # words the voice detection never heard


def test_it_answers_a_hello_said_over_it_but_nothing_more(settings: Settings) -> None:
    over = [(True, 101.0), (False, 105.0), (True, 105.5), (False, 106.5)]
    assert said_by(settings, *over).answers("Hello? Hello?", 106.5)
    g = said_by(settings, *over)
    assert not g.answers("Hello? Yes, speaking.", 106.5)
    g.finished_at = 110.0
    assert not g.answers("Hello? Hello?", 111.0)  # it is over: they are asking again


def test_the_same_words_get_the_same_answer_later(settings: Settings) -> None:
    g = said_by(settings, (True, 101.0), (False, 103.0))
    assert g.answers("Hello?", 103.0)
    g.finished_at = 103.1
    assert g.answers("Hello?", 103.2) and not g.answers("Hello? Yes.", 105.0)


def test_a_greeting_that_never_starts_answers_nothing(settings: Settings) -> None:
    g = said_by(settings, (True, 101.0), (False, 103.0))
    g.started_at = None
    assert g.answers("Hello?", 101.8 + START_S)
    assert not g.answers("Hello? Hello?", 102.0 + START_S)


def test_it_is_lost_when_its_turn_brings_no_sound_or_never_comes(settings: Settings) -> None:
    g = said_by(settings)
    assert not g.lost(200.0)  # it started
    g.started_at = None
    assert not g.lost(101.8 + START_S) and g.lost(102.0 + START_S)
    g.connect_s = 2.5  # its voice connects with this line
    assert not g.lost(104.3 + START_S) and g.lost(104.5 + START_S)
    g.broken = True  # it has failed already
    assert g.lost(102.0 + START_S)
    g.queued_at = None
    assert not g.lost(99.9 + GIVE_UP_S) and g.lost(100.0 + GIVE_UP_S)


# ── Claude reads the prompt while it rings ──


@pytest.fixture
def claude(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """Has the prompt read, and `asks` what the test says."""
    c: dict[str, Any] = {"read": 0, "asks": None}

    async def read_ahead(_cfg: Any, s: Settings, _session: Any, client: Any) -> dict[str, Any]:
        assert client == "client"
        c["read"] += 1
        if c["asks"]:
            await c["asks"]()
        return {**model.usage_row(s.llm_model), "cacheWrite": 6000, "requests": 1}

    monkeypatch.setattr(Greeting, "_read", read)
    monkeypatch.setattr(pl, "build_llm_client", lambda _cfg: "client")
    monkeypatch.setattr(model, "read_ahead", read_ahead)
    return c


@pytest.mark.parametrize("first", ["the reading", "the call"])
async def test_claude_reads_the_prompt_over_the_connection_the_call_talks_on(
    settings: Settings, claude: dict[str, Any], first: str
) -> None:
    g = ring(settings, Provider())
    assert g.call is not None and g._reading is not None
    if first == "the call":  # it has put its own totals there by then
        g.call.usage = {"llm": {**model.usage_row(settings.llm_model), "input": 5, "requests": 1}}
    await g._reading
    assert g.models["llm"] == "client" and claude["read"] == 1
    row = g.call.usage["llm"]
    assert (row["cacheWrite"], row["requests"], row["input"]) == ((6000, 1, 0) if first == "the reading" else (6000, 2, 5))


async def test_a_prompt_that_was_not_read_ahead_costs_the_call_nothing(
    settings: Settings, claude: dict[str, Any], caplog: pytest.LogCaptureFixture
) -> None:
    async def refused() -> None:
        raise RuntimeError("no")

    claude["asks"] = refused
    g = ring(settings, Provider())
    with caplog.at_level(logging.WARNING, logger="voice.greeting"):
        await g._reading  # type: ignore[misc]
    assert "llm" not in g.call.usage and "prompt not read ahead" in caplog.text  # type: ignore[union-attr]


async def test_a_gemini_live_call_asks_claude_nothing(settings: Settings, claude: dict[str, Any], monkeypatch: pytest.MonkeyPatch) -> None:
    from voice_service import live_engine

    monkeypatch.setattr(live_engine, "live_wanted", lambda _session: {"model": "gemini"})
    g = Greeting(call=ring(settings, Provider()).call)
    await g._read(merge(None, settings), settings, asyncio.ensure_future(asyncio.sleep(0, make_session())))  # type: ignore[arg-type]
    assert g.models == {} and claude["read"] <= 1


async def test_a_call_nobody_takes_stops_the_reading(settings: Settings, claude: dict[str, Any]) -> None:
    async def forever() -> None:
        await asyncio.Event().wait()

    claude["asks"] = forever
    g = ring(settings, Provider())
    await until(lambda: claude["read"])
    await g.close()
    await asyncio.sleep(0)
    assert g._reading is not None and g._reading.cancelled()
