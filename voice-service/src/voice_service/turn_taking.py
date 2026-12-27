"""When the caller's turn is over. Smart Turn judges their voice once they have been quiet for `turn_silence_s`. It is trained
on few of our languages and often takes a short answer for an unfinished one, and Pipecat asks it only once: every "Yes." it got
wrong cost the whole `turn_max_wait_s`. So it looks again while the quiet lasts, and what they said counts too.

Measured on 52 finished sentences in Tamil, Hindi and English (2026-12-27): after 0.2 s of quiet it knew 24 of them, after 0.5 s
34, after 0.9 s 40, and the words settle all but 3 of the rest. No unfinished one was judged finished at 0.2 s."""

from __future__ import annotations

from typing import Any

from pipecat.audio.turn.base_turn_analyzer import EndOfTurnState
from pipecat.turns.user_stop.turn_analyzer_user_turn_stop_strategy import TurnAnalyzerUserTurnStopStrategy

from .greeting import BYES, HELLOS, PICK_UPS, YES, _besides, _words

LOOKS_S = (0.15, 0.3, 0.5, 0.7)  # of further quiet, after the first look

NO = frozenset(_words(
    "no nope nah nahi nahin नहीं नही नको नाही வேண்டாம் வேணாம் வேண்டாங்க இல்ல இல்லை இல்லங்க వద్దు వద్దండి లేదు లేదండి "
    "ಬೇಡ ಇಲ್ಲ വേണ്ട ഇല്ല না નહીં ના"
))
# What makes a "no" longer without leaving it open.
WITH_NO = frozenset(" ".join(_words(p)) for p in (
    "not interested, i'm not interested, i am not interested, not now, now, need, interest, interested, "
    "चाहिए, जरूरत, जरूरत है, ज़रूरत है, अभी, interest है, मुझे interest है, गरज, "
    "தேவை, எனக்கு interest, எனக்கு, అవసరం, ಅಗತ್ಯ, ആവശ്യം, লাগবে, দরকার, જરૂર"
).split(","))


def said_it_all(text: str) -> bool:
    """A question, or a short answer nobody goes on after: "yes", "no, not interested", "okay, bye", "who is this". A full stop
    says nothing: the speech-to-text writes one after "My shop is called" too."""
    if text.rstrip().endswith(("?", "؟")):
        return True
    words = _words(text)
    no = [w for w in words if w in NO]
    rest = " ".join(w for w in words if w not in YES and w not in HELLOS and w not in BYES and w not in NO)
    return bool(words) and (not rest or _besides(text) in PICK_UPS or (bool(no) and rest in WITH_NO))


class CallTurnStop(TurnAnalyzerUserTurnStopStrategy):
    """Their turn ends at the first look that finds it finished, once it is transcribed; at the latest after the analyzer's own
    longest wait."""

    _quiet = 0.0
    _looks: tuple[float, ...] = ()

    async def _handle_vad_user_stopped_speaking(self, frame: Any) -> None:
        self._quiet, self._looks = 0.0, LOOKS_S
        await super()._handle_vad_user_stopped_speaking(frame)

    async def _handle_input_audio(self, frame: Any) -> None:
        await super()._handle_input_audio(frame)
        if not self._undecided():
            return
        self._quiet += len(frame.audio) / 2 / frame.num_channels / frame.sample_rate
        if not self._looks or self._quiet < self._looks[0]:
            return
        self._looks = tuple(at for at in self._looks if at > self._quiet)
        state, prediction = await self._turn_analyzer.analyze_end_of_turn()
        await self._handle_prediction_result(prediction)
        if state == EndOfTurnState.COMPLETE:
            await self._over()

    async def _handle_transcription(self, frame: Any) -> None:
        await super()._handle_transcription(frame)
        if self._undecided() and said_it_all(frame.text):
            await self._over()

    def _undecided(self) -> bool:
        return self._vad_stopped and not self._vad_user_speaking and not self._turn_complete

    async def _over(self) -> None:
        self._turn_complete = True
        await self._maybe_report_user_turn_stopped()
