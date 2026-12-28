"""The changes the person asks for on the call, from asked to on their page, and what the agent says while one is made.

The controller tells the call about each one (POST /calls/{id}/inject, {"change": ...}): change_requested, change_started,
then change_applied or change_failed. They may come twice or out of order: a change is kept once, its state never goes back
(applied and failed are final), and an outcome for a change the call never heard of opens nothing.

`Work.tick` is fed a clock and how long both sides have been quiet; the pipeline asks only while nobody speaks and no reply
is owed (pipeline.work_step). While a change is open it gives a short prepared line on what is being done, after FIRST_S of
quiet and then NEXT_S more: at most MAX_LINES about one change, never one already said in the call, and never that it is done
before it is. Its outcome gets a line of its own; a failure with a reason goes to the model, to tell in the call's language. A
change open LONG_S gets one line that it needs longer and comes on WhatsApp, and the call ends behind it.

While one is open, a turn of only small words ("okay", "hmm", "சரி", a laugh) gets no reply: `small_words`.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any

from . import phrases
from .greeting import YES, _words

FIRST_S = 4.5  # of quiet on both sides before the first line about a change
NEXT_S = 8.0  # and before each one after it
TOLD_S = 1.0  # before its outcome is told
LONG_S = 45.0  # open this long since it started: the finished page comes on WhatsApp
MAX_LINES = 3  # about one change
SLOW_S = 20.0  # a change that usually takes longer hears no "a few seconds"

EVENTS = {"change_requested": "asked", "change_started": "working", "change_applied": "applied", "change_failed": "failed"}
RANK = {"asked": 0, "working": 1, "applied": 2, "failed": 2}
KINDS = ("photo", "text", "look", "section", "detail")

FIRST = ("work.now.first", "work.now.second")  # about the call's first change
LATER = ("work.next", "work.now.second", "work.now.first")
STILL = (
    ("work.still.first", "work.still.second", "work.still.third", "work.now.second"),
    ("work.still.second", "work.still.third", "work.still.first"),
)
UNTIMED = frozenset({"work.now.first", "work.still.third"})  # the lines that promise no time

NOTE = (
    "[The changes they asked for on this call, in order: {changes}. Never say one is finished before this says so, and don't "
    "ask for one again.]"
)
FAILED_NOTE = (
    "[The change they asked for, {thing}, could not be made: {reason}. Tell them so honestly in one short sentence, in the "
    "language of the call, then carry on.]"
)
DETERMINERS = frozenset("the a an your my our this that these those its their his her".split())


@dataclass(frozen=True)
class Change:
    """One event of a change, as the controller posted it."""

    event: str
    id: str
    asked: str | None = None  # the person's words
    what: str | None = None  # one of KINDS
    label: str | None = None  # a few English words: "opening hours"
    seconds: float | None = None  # how long it usually takes (change_started)
    took: float | None = None
    reason: str | None = None  # plain English (change_failed)
    partly: bool = False


def _text(v: Any, most: int) -> str | None:
    if not isinstance(v, str):
        return None
    return " ".join(v.split())[:most] or None


def _seconds(v: Any) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= 3600:
        return None
    return float(v)


def parse(body: Any) -> Change | None:
    """The `change` of an inject body; None when it isn't one (no known event, or no changeId). A field of the wrong kind is
    left out."""
    if not isinstance(body, dict) or body.get("event") not in EVENTS:
        return None
    cid = body.get("changeId")
    if not isinstance(cid, str) or not cid.strip() or len(cid) > 100:
        return None
    what = body.get("what")
    return Change(
        event=body["event"],
        id=cid.strip(),
        asked=_text(body.get("asked"), 300),
        what=what if isinstance(what, str) and what in KINDS else None,
        label=(_text(body.get("label"), 60) or "").strip(" .,;:!?") or None,
        seconds=_seconds(body.get("seconds")),
        took=_seconds(body.get("took")),
        reason=_text(body.get("reason"), 300),
        partly=body.get("partly") is True,
    )


def english(label: str) -> str:
    """A label as a line says it: "opening hours" -> "the opening hours"."""
    first, _, rest = label.partition(" ")
    if first.lower() in DETERMINERS:
        return f"{first.lower()} {rest}".strip()
    return f"the {label}"


@dataclass
class Wish:
    id: str
    state: str  # asked, working, applied, failed
    opened: float
    asked: str | None = None
    what: str | None = None
    label: str | None = None
    seconds: float | None = None
    took: float | None = None
    reason: str | None = None
    partly: bool = False
    started: float | None = None
    lines: int = 0  # said about it while it was made
    told: bool = False  # its outcome
    heard: bool = True  # False: only an outcome came, for a change the call never heard of

    @property
    def open(self) -> bool:
        return RANK[self.state] < 2


@dataclass(frozen=True)
class Say:
    text: str
    kind: str  # progress, applied, partly, failed, longer: for the call log
    end: bool = False  # the call ends behind it
    nudge: bool = False  # not a line: a note the model answers in its own words


@dataclass
class Work:
    language: str = "en"
    wishes: dict[str, Wish] = field(default_factory=dict)  # in the order asked
    said: set[str] = field(default_factory=set)  # its lines so far
    keys: set[str] = field(default_factory=set)  # and the catalog keys they came from
    handed_over: bool = False  # it took too long: the finished page comes on WhatsApp
    changed: bool = False  # the model's note is due

    @property
    def open(self) -> bool:
        return any(w.open for w in self.wishes.values())

    def on(self, c: Change, now: float) -> bool:
        """One event. True when the list of changes moved on."""
        state = EVENTS[c.event]
        w = self.wishes.get(c.id)
        if w is None:
            # Kept even when it is only an outcome, so that a request coming late doesn't open it.
            w = self.wishes[c.id] = Wish(c.id, state, now, heard=RANK[state] < 2, told=RANK[state] == 2)
            if not w.heard:
                return False
            self._fill(w, c)
            if state == "working":
                w.started = now
            self.changed = True
            return True
        if not w.open:
            return False
        moved = self._fill(w, c)
        if RANK[state] > RANK[w.state]:
            w.state = state
            if state == "working":
                w.started = now
            moved = True
        self.changed = self.changed or moved
        return moved

    def _fill(self, w: Wish, c: Change) -> bool:
        """What the event tells of the change; True when any of it is new."""
        new = False
        for name in ("asked", "what", "label", "seconds", "took", "reason"):
            v = getattr(c, name)
            if v is not None and v != getattr(w, name):
                setattr(w, name, v)
                new = True
        if c.partly and not w.partly:
            w.partly = new = True
        return new

    def current(self) -> Wish | None:
        """The change being made, else the first still to start."""
        open_ = [w for w in self.wishes.values() if w.open]
        return next((w for w in open_ if w.state == "working"), open_[0] if open_ else None)

    def _clocks(self) -> list[float]:
        """When the changes that count against LONG_S began: those being made, or with none being made, those asked for."""
        open_ = [w for w in self.wishes.values() if w.open]
        made = [w.started for w in open_ if w.state == "working" and w.started is not None]
        return made or [w.opened for w in open_]

    def tick(self, now: float, quiet_s: float) -> Say | None:
        """What to say now, if anything; `quiet_s`: how long both sides have been quiet."""
        for w in self.wishes.values():
            if not w.open and not w.told:
                if quiet_s < TOLD_S:
                    return None
                w.told = True
                return self._outcome(w)
        if self.handed_over:
            return None  # what is still made comes on WhatsApp
        if any(now - since >= LONG_S for since in self._clocks()):
            if quiet_s < TOLD_S:
                return None
            self.handed_over = True
            return Say(self._line("work.longer"), "longer", end=True)
        w = self.current()
        if w is None or w.lines >= MAX_LINES or quiet_s < (NEXT_S if w.lines else FIRST_S):
            return None
        keys = STILL[w.lines - 1] if w.lines else LATER if self.said else FIRST
        if w.seconds and w.seconds > SLOW_S:
            keys = tuple(k for k in keys if k in UNTIMED)
        text = self._pick(keys, w)
        if text is None:
            return None
        w.lines += 1
        return Say(text, "progress")

    def _outcome(self, w: Wish) -> Say:
        if w.state == "applied" and w.partly:
            return Say(self._pick(("work.partly",), w) or self._line("work.partly", w), "partly")
        if w.state == "applied":
            return Say(self._pick(("work.applied.first", "work.applied.second"), w) or self._line("work.applied.first", w), "applied")
        if w.reason:
            return Say(FAILED_NOTE.format(thing=self._named(w), reason=w.reason), "failed", nudge=True)
        return Say(self._line("work.failed", w), "failed")

    def thing(self, w: Wish) -> str:
        """The change as a line names it: on an English call its label, else a word for its kind."""
        lang = phrases.base_language(self.language)
        if lang == "en" and w.label:
            return english(w.label)
        return phrases.catalog(lang)[f"work.thing.{w.what or 'any'}"]

    def _line(self, key: str, w: Wish | None = None) -> str:
        text = phrases.catalog(phrases.base_language(self.language))[key]
        return text.replace("{thing}", self.thing(w)) if w is not None else text

    def _pick(self, keys: tuple[str, ...], w: Wish) -> str | None:
        """The first line not said yet in this call, from a key not used yet where there is one."""
        fresh = [(k, t) for k in keys if (t := self._line(k, w)) not in self.said]
        if not fresh:
            return None
        key, text = next((kt for kt in fresh if kt[0] not in self.keys), fresh[0])
        self.said.add(text)
        self.keys.add(key)
        return text

    def _named(self, w: Wish) -> str:
        """The change for the model: its label or kind, with the person's words when the controller sent them."""
        name = english(w.label) if w.label else phrases.catalog("en")[f"work.thing.{w.what or 'any'}"]
        return f'{name} (they said: "{w.asked}")' if w.asked else name

    def _state(self, w: Wish) -> str:
        if w.state == "asked":
            return "asked for, not started yet"
        if w.state == "working":
            return "being made now" + (f", usually about {round(w.seconds)} s" if w.seconds else "")
        if w.state == "applied":
            return "partly finished: only part of it is on their page" if w.partly else "finished: it is on their page now"
        return "could not be made" + (f" ({w.reason})" if w.reason else "")

    def note(self) -> str:
        """The changes as the model is to know them, beside the conversation."""
        return NOTE.format(changes="; ".join(f"{self._named(w)}: {self._state(w)}" for w in self.wishes.values() if w.heard))


# What says only "go on": a yes, "hmm", "fine", a word of respect, a laugh, a noise the speech-to-text names. Nothing here says
# no, stop, wait, bye or thanks, or asks anything: those are answered.
SMALL = YES | frozenset(_words(
    "ok okk okie okey k kk mm mmm mmhm mhm mhmm hmm hmmm hm uh huh uhh um umm uhm ah aha ahh oh ohh ooh achha accha acha "
    "achcha acchha theek thik hai haa sure fine right alright cool good nice great perfect super please sir madam mam maam ji "
    "jee bhai bhaiya anna akka sari seri sare sarey chalo chalega ha hah haha hahaha hehe hehehe hihi lol laugh laughs "
    "laughing laughter noise inaudible cough coughs "
    "ठीक है अच्छा अच्छे हम्म हम्म्म हूँ हूं हुं सही बढ़िया सर मैडम भैया भाई दीदी चलो चलेगा ओह आह हाहा "
    "बरं बरे बरोबर ठीके छान आहे चालेल "
    "சரி சரிங்க சரிப்பா சரிம்மா சரிங்கம்மா ம்ம் ம்ம்ம் ஓகேங்க ஓக்கே ஆங் சூப்பர் நல்லது அண்ணா அக்கா சார் மேடம் "
    "సరే సరేనండి సరేండి అలాగే అలాగేనండి ఊ ఊఁ హ్మ్ మ్మ్ అండి సార్ మేడం అన్నా సూపర్ "
    "ಸರಿ ಆಯ್ತು ಹೂಂ ಹೂ ಹ್ಮ್ ಸರ್ ಸಾರ್ ಮೇಡಂ ಅಣ್ಣ ಸೂಪರ್ "
    "ശരി ഉം ഹും ആഹ് ശരിയാ സാർ സർ മാഡം ചേട്ടാ ചേച്ചി സൂപ്പർ "
    "ঠিক আছে আচ্ছা হুম হুঁ দাদা দিদি ভাই স্যার ম্যাডাম দারুণ "
    "સારું બરાબર હમ્મ ઠીક છે ભાઈ બેન સર મેડમ સરસ"
))
# "Do that", once the small words are taken out of it.
DO_IT = frozenset(" ".join(_words(p)) for p in (
    "do it, do that, do, go ahead, carry on, go on, please do, kar do, kar dijiye, karo, kariye, kar lo, "
    "कर दो, कर दीजिए, कर दीजिये, करो, करिए, करिये, कीजिए, कीजिये, कर लो, कर लीजिए, करा, करून टाका, "
    "பண்ணுங்க, பண்ணு, செய்யுங்க, பண்ணிடுங்க, చేయండి, చెయ్యండి, చేసేయండి, కానివ్వండి, ಮಾಡಿ, ಮಾಡ್ಬಿಡಿ, ಮಾಡಿಬಿಡಿ, "
    "ചെയ്തോ, ചെയ്യൂ, ചെയ്തോളൂ, করুন, করে দিন, করো, করে দাও, કરો, કરી દો, કરી નાખો, કરી દેજો"
).split(","))
_MARKS = re.compile(r"[\[\]{}<>*_~]")  # "[laughter]"


def small_words(text: str) -> bool:
    """Only small words, or nothing that is a word: "okay", "hmm", "சரி", "ठीक है", "do that", a laugh. Never a question."""
    if "?" in text or "؟" in text:
        return False
    words = _words(_MARKS.sub(" ", text))
    if len(words) > 6:
        return False
    rest = " ".join(w for w in words if w not in SMALL)
    return not rest or rest in DO_IT
