"""A short word the moment they have finished ("சரிங்க…"), in the call's own voice, while Claude still thinks about its answer.
People on the phone do that, and a second without a sound passes for a bad line. The words are made while the phone rings and
kept for the calls after it, so they sound at once; the answer follows behind them.

None where a person wouldn't say one: to a hello, a "who is this?", a goodbye. Claude doesn't learn which one was said (seeing
them, it writes them itself); `note` tells it that the line says them."""

from __future__ import annotations

import asyncio
import random
from array import array
from dataclasses import dataclass, field
from itertools import count
from typing import TYPE_CHECKING, Any

import httpx

from .calls import Call
from .controller import Session
from .greeting import LINE_RATE, PICK_UPS, ReadyAudio, _besides, _words, make_audio, only_hello, says_bye
from .log import get_logger
from .provider_config import VoiceConfig

if TYPE_CHECKING:
    from .config import Settings

log = get_logger("voice.reactions")

# By language: after something they told, and after a question. They fit a yes, a no and any fact alike.
WORDS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "en": (("Okay,", "Right,", "Ah, okay,", "Got it,"), ("Well,", "So,")),
    "hi": (("अच्छा,", "जी, ठीक है,", "ओके जी,", "हाँ जी,"), ("देखिए,", "जी, वो,")),
    "ta": (("சரிங்க,", "ஓ, ஓகே,", "ஆ, சரி,", "ஓகேங்க,"), ("அது வந்து,", "அதுவாங்க,")),
    "te": (("సరేనండి,", "ఓ, ఓకే,", "ఆ, సరే,", "ఓకే అండి,"), ("అదా అండి,", "అంటే,")),
    "kn": (("ಸರಿ,", "ಓ, ಓಕೆ,", "ಆ, ಸರಿ,", "ಆಯ್ತು,"), ("ಅದಾ,", "ಅಂದ್ರೆ,")),
    "ml": (("ശരി,", "ഓ, ഓക്കേ,", "ആ, ശരി,", "ഓക്കേ,"), ("അതോ,", "അത് പിന്നെ,")),
    "mr": (("बरं,", "ओके, ठीक आहे,", "अच्छा,", "हो, बरं,"), ("म्हणजे,", "हो, ते,")),
    "bn": (("আচ্ছা,", "ও, ওকে,", "হ্যাঁ, ঠিক আছে,", "ওকে,"), ("আসলে,", "মানে,")),
    "gu": (("અચ્છા,", "ઓ, ઓકે,", "હા, બરાબર,", "સારું,"), ("એટલે,", "હા, એ તો,")),
}

QUIET = 260  # of 32768: below it is the breath around a word
LEAD_S, TAIL_S = 0.02, 0.12  # what is left of it

_made: dict[tuple[Any, ...], ReadyAudio] = {}  # for every call of this process: a voice says a word once
_ids = count(1)


def wanted(session: Session, s: Any) -> bool:
    from .live_engine import live_wanted

    return bool(getattr(s, "reactions", True)) and session.language in WORDS and not live_wanted(session)


def note(session: Session, s: Any) -> str:
    """What Claude is told about them, behind the call's prompt."""
    if not wanted(session, s):
        return ""
    told, asked = WORDS[session.language]
    return (
        f'\n\nTHE LINE REACTS FOR YOU\nThe moment they finish, they hear a short word in your voice ("{told[0].rstrip(",")}", '
        f'"{told[2].rstrip(",")}", after a question "{asked[0].rstrip(",")}"), and your reply plays right behind it. So never open '
        "with a word like that yourself, nor with praise that fits anything (super, great, nice): your first words are about what "
        "they said, or your question."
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

    told: list[ReadyAudio] = field(default_factory=list)
    asked: list[ReadyAudio] = field(default_factory=list)
    unwritten: str = ""  # said, and not in the transcript yet
    _making: asyncio.Task[None] | None = None

    def pick(self, said: str) -> ReadyAudio | None:
        """The one for what they said: the one that wasn't used for longest."""
        if not _words(said) or only_hello(said) or says_bye(said) or _besides(said) in PICK_UPS:
            return None
        own = self.asked if said.rstrip().endswith(("?", "؟")) else self.told
        if not own:
            return None
        own.append(own.pop(0))
        return own[-1]

    def frames(self, word: ReadyAudio) -> list[Any]:
        """For the transport itself: the voice, which takes one line after the other, is left free for the answer. Without a
        text, so that Claude's context doesn't get it."""
        from pipecat.frames.frames import TTSAudioRawFrame, TTSStartedFrame, TTSStoppedFrame

        self.unwritten = word.text
        line = f"reaction-{next(_ids)}"
        return [
            TTSStartedFrame(context_id=line),
            TTSAudioRawFrame(audio=word.pcm, sample_rate=LINE_RATE, num_channels=1, context_id=line),
            TTSStoppedFrame(context_id=line),
        ]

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
        voice = (engine, repr(tts._settings))
        for words, own in zip(WORDS[session.language], (self.told, self.asked), strict=True):
            for text in random.sample(words, len(words)):
                if (*voice, text) not in _made:
                    audio = await make_audio(http, cfg, s, session, call, text)
                    _made[(*voice, text)] = ReadyAudio(text, engine, trimmed(audio.pcm))
                own.append(_made[(*voice, text)])


async def react(rt: Any) -> None:
    """They have finished, and a reply is owed."""
    own, turns = rt.greeting.reactions, rt.transcript.turns
    if own is None or rt.greeting.finished_at is None or rt.end is not None or rt.failed:
        return
    since = next((i for i in range(len(turns), 0, -1) if turns[i - 1]["role"] != "user"), 0)
    word = own.pick(" ".join(t["text"] for t in turns[since:]))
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
