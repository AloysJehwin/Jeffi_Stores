"""A short word the moment they have finished ("சரிங்க…"), in the call's own voice, while Claude still thinks about its answer.
People on the phone do that, and a second without a sound passes for a bad line. The words (reaction_words.py) are made while
the phone rings and kept for the calls after it, so they sound at once; the answer follows behind them.

None where a person wouldn't say one: to a hello, a "who is this?", a goodbye. Claude doesn't learn which one was said (seeing
them, it writes them itself); `note` tells it that the line says them, and openings.py takes a second one off its reply."""

from __future__ import annotations

import asyncio
import time
from array import array
from collections.abc import Callable
from dataclasses import dataclass, field
from itertools import count
from typing import TYPE_CHECKING, Any

import httpx

from .calls import Call
from .controller import Session
from .greeting import LINE_RATE, PICK_UPS, ReadyAudio, _besides, _words, make_audio, only_hello, says_bye
from .log import get_logger
from .openings import Opening
from .provider_config import VoiceConfig
from .reaction_words import WORDS, Words, called_for, going

if TYPE_CHECKING:
    from .config import Settings

log = get_logger("voice.reactions")

QUIET = 260  # of 32768: below it is the breath around a word
LEAD_S, TAIL_S = 0.02, 0.12  # what is left of it
ONCE = ("lead", "well")
TALKED_ON_S = 2.5  # they went on after a pause, over a word or right behind it: a second one sounds like a machine
OFFER_BY = 2  # "it's nothing much" leads into the offer; behind a later "go on" it would make that small
SOONEST = (*ONCE, "agreed", "cost", "asked", "told")  # as calls go

# What Claude reads last, behind each thing they said. A small model keeps to that and forgets the same rules at the top:
# without it, half of its replies said back what it had just been told (made-up calls, 2026-12-27).
SAID = 'They have just heard you say "{word}". Carry on from there in the same breath: '
RULES = (
    "fifteen words at most, one question at most. No reaction word, no praise, no word about noting or saving. What they told you "
    "is not said back, unless it has to be checked; what they agreed to is not asked again, what is on its way is not announced "
    "again; no sentence of yours comes twice."
)
GOODBYE = "They are going: one short goodbye, no question and nothing to remember."

_made: dict[tuple[Any, ...], ReadyAudio] = {}  # for every call of this process: a voice says a word once
_ids = count(1)


def wanted(session: Session, s: Any) -> bool:
    from .live_engine import live_wanted

    return bool(getattr(s, "reactions", True)) and session.language in WORDS and not live_wanted(session)


def note(session: Session, s: Any) -> str:
    """What Claude is told about them, behind the call's prompt."""
    if not wanted(session, s):
        return ""
    w = Words(*(kind[0].rstrip(",") for kind in WORDS[session.language]))
    return (
        f'\n\nTHE LINE REACTS FOR YOU\nThe moment they finish, they hear a short word in your voice, and your reply plays right behind it, '
        f'in the same breath: "{w.agreed}" after a yes or a wish, "{w.told}" after anything else they tell, "{w.asked}" after a question, '
        f'"{w.cost}" when it is about money or how that works, "{w.lead}" when they ask what you call about, and "{w.well}" when they ask how '
        "you are. So start with what you have to say: a reaction, praise or thanks of your own would be the second one in a row."
    )


def trimmed(pcm: bytes) -> bytes:
    """Without the silence a voice puts around a line: it would be waited for."""
    samples = array("h", pcm)
    step = LINE_RATE // 100
    loud = [i for i in range(0, len(samples), step) if max(map(abs, samples[i : i + step])) > QUIET]
    if not loud:
        return pcm
    first = max(0, loud[0] - int(LEAD_S * LINE_RATE))
    return samples[first : loud[-1] + step + int(TAIL_S * LINE_RATE)].tobytes()


@dataclass
class Reactions:
    """One call's words. One without audio (yet) isn't said."""

    made: dict[str, list[ReadyAudio]] = field(default_factory=dict)  # by the fields of Words
    language: str = ""
    last: str = ""
    unwritten: str = ""  # said, and not in the transcript yet
    heard: int = 0  # how often they have finished
    until: float = 0.0  # when the last one has been played
    _making: asyncio.Task[None] | None = None

    def pick(self, said: str) -> ReadyAudio | None:
        """The one for what they said: the one that wasn't used for longest."""
        if not _words(said) or only_hello(said) or says_bye(said) or _besides(said) in PICK_UPS:
            return None
        self.heard += 1
        for kind in called_for(said, self.language):
            if (own := self.made.get(kind)) and (kind != "lead" or self.heard <= OFFER_BY):
                word = next((w for w in own if w.text != self.last), own[0])
                own.remove(word)
                if kind not in ONCE:
                    own.append(word)
                self.last = word.text
                return word
        return None

    def frames(self, word: ReadyAudio) -> list[Any]:
        """For the transport itself: the voice, which takes one line after the other, is left free for the answer. Without a
        text, so that Claude's context doesn't get it."""
        from pipecat.frames.frames import TTSAudioRawFrame, TTSStartedFrame, TTSStoppedFrame

        self.unwritten, self.until = word.text, time.monotonic() + len(word.pcm) / 2 / LINE_RATE
        line = f"reaction-{next(_ids)}"
        sound = TTSAudioRawFrame(audio=word.pcm, sample_rate=LINE_RATE, num_channels=1, context_id=line)
        sound.interruptible = False  # they go on talking: a person finishes the word, half of one is a fault on the line
        return [TTSStartedFrame(context_id=line), sound, TTSStoppedFrame(context_id=line)]

    def finished(self, serializer: Any) -> Any:
        """The same for the provider, who drops what it still has of a line when they cut in."""
        from pipecat.frames.frames import InterruptionFrame

        send: Callable[[Any], Any] = serializer.serialize

        async def serialize(frame: Any) -> Any:
            return None if isinstance(frame, InterruptionFrame) and time.monotonic() < self.until else await send(frame)

        serializer.serialize = serialize
        return serializer

    def written(self) -> str:
        """For the transcript, in front of the answer behind it."""
        word, self.unwritten = self.unwritten, ""
        return word

    async def make(
        self, call: Call, cfg: VoiceConfig, s: Settings, session: Session, http: httpx.AsyncClient, first: asyncio.Task[Any] | None = None
    ) -> None:
        """One after the other, and behind the greeting (`first`), which is waited for."""
        from .pipeline import call_tts

        if first is not None:
            await asyncio.wait({first})
        tts, engine, _ = call_tts(cfg, s, session)
        voice, self.language = (engine, repr(tts._settings)), session.language
        for kind in SOONEST:
            own = self.made.setdefault(kind, [])
            for text in getattr(WORDS[session.language], kind):
                if (*voice, text) not in _made:
                    audio = await make_audio(http, cfg, s, session, call, text)
                    _made[(*voice, text)] = ReadyAudio(text, engine, trimmed(audio.pcm))
                own.append(_made[(*voice, text)])


def opening(rt: Any) -> Opening:
    """For the reply that begins now."""
    own, heard = rt.greeting.reactions, _heard(rt)
    chat = any(t.get("name") == "addDetails" for t in rt.session.tools)  # others check an order, an address, a time
    return Opening(rt.session.language, own.unwritten if own is not None else "", heard if chat and not heard.endswith(("?", "؟")) else "")


def _heard(rt: Any) -> str:
    """All they said since the agent's last words."""
    turns = rt.transcript.turns
    since = next((i for i in range(len(turns), 0, -1) if turns[i - 1]["role"] != "user"), 0)
    return " ".join(t["text"] for t in turns[since:]).strip()


def reminder(rt: Any) -> str:
    """For the reply that is asked for now."""
    own = rt.greeting.reactions
    word = own.unwritten.rstrip(",. ") if own is not None else ""
    return f"<line>{SAID.format(word=word) if word else ''}{GOODBYE if going(_heard(rt), rt.session.language) else RULES}</line>"


async def react(rt: Any) -> None:
    """They have finished, and a reply is owed."""
    own = rt.greeting.reactions
    if own is None or rt.greeting.finished_at is None or rt.end is not None or rt.failed:
        return
    if own.unwritten and time.monotonic() < own.until + TALKED_ON_S:
        return
    word = own.pick(_heard(rt))
    if word is not None:
        rt.turn.on_filler_queued()
        for f in own.frames(word):
            await rt.line.queue_frame(f)


async def _prepare(
    r: Reactions, call: Call, cfg: VoiceConfig, s: Settings, session_task: asyncio.Task[Session], http: httpx.AsyncClient, first: asyncio.Task[Any] | None
) -> None:
    try:
        session = await asyncio.shield(session_task)
        if wanted(session, s):
            await r.make(call, cfg, s, session, http, first)
    except Exception as e:  # noqa: BLE001
        log.warning("short words not made", callId=call.call_id, error=type(e).__name__)


def prepare(
    call: Call, cfg: VoiceConfig, s: Settings, session_task: asyncio.Task[Session], http: httpx.AsyncClient, first: asyncio.Task[Any] | None = None
) -> Reactions:
    r = Reactions()
    r._making = asyncio.ensure_future(_prepare(r, call, cfg, s, session_task, http, first))
    return r
