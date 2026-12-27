"""Conversation timing for one call, sent with the terminal event as `metrics` (controller lib/outreach/call-metrics.ts).

Fed monotonic times: bot audio start/stop, and caller speech start/stop from the VAD, back-dated so they can arrive after
a later bot event. The figures come from the spans in time order at the end, not from the order the events arrived.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

REPLY_MAX_S = 30.0  # a longer wait is not a reply
OVERTALK_MIN_S = 0.3

Span = tuple[float, float]


@dataclass
class _Side:
    """One side's speech: closed spans in time order, and the start of the one still open."""

    spans: list[Span] = field(default_factory=list)
    open_at: float | None = None

    def start(self, t: float) -> None:
        if self.open_at is None:  # a repeat (the frame goes both ways) is ignored
            self.open_at = max(t, self.spans[-1][1]) if self.spans else t

    def stop(self, t: float) -> None:
        if self.open_at is not None:  # a stop with nothing open is ignored
            self.spans.append((self.open_at, max(t, self.open_at)))
            self.open_at = None

    def closed_at(self, end: float | None) -> list[Span]:
        if self.open_at is None or end is None:
            return self.spans
        return [*self.spans, (self.open_at, max(end, self.open_at))]


@dataclass
class TalkMetrics:
    bot: _Side = field(default_factory=_Side)
    caller: _Side = field(default_factory=_Side)
    picked_up_at: float | None = None  # answered or the line open, whichever came first
    greeting_at: float | None = None  # its first audio

    def greeting_started(self, t: float) -> None:
        if self.greeting_at is None:
            self.greeting_at = t

    def bot_started(self, t: float) -> None:
        self.bot.start(t)

    def bot_stopped(self, t: float) -> None:
        self.bot.stop(t)

    def caller_started(self, t: float) -> None:
        self.caller.start(t)

    def caller_stopped(self, t: float) -> None:
        self.caller.stop(t)

    def report(self, end: float | None = None, hello_end: float | None = None) -> dict[str, Any] | None:
        """The metrics in ms, None when neither side was heard. A span still open closes at `end`, or is left out.
        `hello_end`: when their first words ended (the greeting's cue hears them earlier than the VAD's events tell)."""
        bot, caller = self.bot.closed_at(end), self.caller.closed_at(end)
        if not bot and not caller:
            return None
        gaps, overtalks = replies(bot, caller)
        return {
            "agentTalkMs": ms(sum(e - s for s, e in bot)),
            "callerTalkMs": ms(sum(e - s for s, e in caller)),
            "longestMonologueMs": ms(longest_monologue(bot, caller)),
            "replyCount": len(gaps),
            "replyP50Ms": ms(percentile(gaps, 50)) if gaps else None,
            "replyP90Ms": ms(percentile(gaps, 90)) if gaps else None,
            "overTalks": overtalks,
            "greetingDelayMs": self._greeting_after(self.picked_up_at),
            "helloReplyMs": self._greeting_after(hello_end),
        }

    def _greeting_after(self, t: float | None) -> int | None:
        """How long after `t` the greeting started; None when it never did, or came first."""
        return ms(self.greeting_at - t) if t is not None and self.greeting_at is not None and t <= self.greeting_at else None


@dataclass
class AnswerClock:
    """Where the wait for one answer goes: hearing that they have finished, the model's first word, the voice's first sound."""

    quiet_at: float | None = None  # their last sound
    over_at: float | None = None  # their turn is judged over
    word_at: float | None = None
    sound_at: float | None = None  # a short word, or a tool's line, before the answer

    def caller_started(self) -> None:
        self.quiet_at = self.over_at = self.word_at = self.sound_at = None

    def caller_stopped(self, t: float) -> None:
        self.caller_started()
        self.quiet_at = t

    def turn_over(self, t: float) -> None:
        self.over_at = t

    def worded(self, t: float) -> None:
        if self.over_at is not None and self.word_at is None:
            self.word_at = t

    def sounded(self, t: float) -> None:
        if self.over_at is not None and self.sound_at is None:
            self.sound_at = t

    def answered(self, t: float) -> dict[str, int] | None:
        """At the agent's first sound; None when it doesn't answer them (a check-in, a tool's line)."""
        quiet, over, word, sound = self.quiet_at, self.over_at, self.word_at, self.sound_at
        self.caller_started()
        if quiet is None or over is None or word is None:
            return None
        waited = {"waitMs": ms(t - quiet), "hearMs": ms(over - quiet), "thinkMs": ms(word - over), "voiceMs": ms(t - word)}
        return waited if sound is None else {**waited, "soundMs": ms(sound - quiet)}


def replies(bot: list[Span], caller: list[Span]) -> tuple[list[float], int]:
    """At each bot start: the caller still speaking is an over-talk once both run OVERTALK_MIN_S; else, if they spoke
    since the bot last stopped, the wait from their stop is a reply gap. Gaps come back sorted."""
    gaps: list[float] = []
    overtalks, i, prev_stop = 0, 0, -math.inf
    for start, stop in bot:
        while i < len(caller) and caller[i][1] <= start:
            i += 1
        if i < len(caller) and caller[i][0] <= start:
            if min(caller[i][1], stop) - start >= OVERTALK_MIN_S:
                overtalks += 1
        elif i and caller[i - 1][1] > prev_stop and 0 < start - caller[i - 1][1] < REPLY_MAX_S:
            gaps.append(start - caller[i - 1][1])
        prev_stop = stop
    return sorted(gaps), overtalks


def longest_monologue(bot: list[Span], caller: list[Span]) -> float:
    """Bot segments run together until the caller starts speaking; a stretch lasts from its first start to its last
    stop, or to the caller's start when they cut in on it."""
    best, j, k = 0.0, 0, 0
    while k < len(bot):
        start, end = bot[k]
        while j < len(caller) and caller[j][0] <= start:
            j += 1
        cut = caller[j][0] if j < len(caller) else math.inf
        k += 1
        while k < len(bot) and bot[k][0] < cut:
            end = bot[k][1]
            k += 1
        best = max(best, min(end, cut) - start)
    return best


def percentile(xs: list[float], p: float) -> float:
    """Of sorted values, interpolated linearly like numpy.percentile's default."""
    rank = (len(xs) - 1) * p / 100
    lo = int(rank)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (rank - lo)


def ms(seconds: float) -> int:
    return round(seconds * 1000)
