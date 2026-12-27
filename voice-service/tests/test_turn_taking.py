"""When the caller's turn is over (turn_taking.py): the turn model is faked, the audio is silence."""

from __future__ import annotations

import time
from typing import Any

import pytest
from pipecat.audio.turn.base_turn_analyzer import EndOfTurnState
from pipecat.frames.frames import (
    InputAudioRawFrame,
    TranscriptionFrame,
    VADUserStartedSpeakingFrame,
    VADUserStoppedSpeakingFrame,
)

from voice_service.turn_taking import CallTurnStop, said_it_all


class Tasks:
    """Pipecat's task manager; its timers never run out here."""

    def create_task(self, coro: Any, _name: str) -> object:
        coro.close()
        return object()

    async def cancel_task(self, _task: object) -> None:
        return None


class Model:
    """The turn model: finished from the `finished`th look on, or after 1.2 s of quiet."""

    params = None

    def __init__(self, finished: int) -> None:
        self.finished, self.looks, self.quiet = finished, 0, 0.0

    def append_audio(self, audio: bytes, speech: bool) -> EndOfTurnState:
        self.quiet = 0.0 if speech else self.quiet + len(audio) / 32000
        return EndOfTurnState.COMPLETE if self.quiet > 1.2 else EndOfTurnState.INCOMPLETE

    async def analyze_end_of_turn(self) -> tuple[EndOfTurnState, None]:
        self.looks += 1
        return (EndOfTurnState.COMPLETE if self.looks >= self.finished else EndOfTurnState.INCOMPLETE), None

    def update_vad_start_secs(self, _s: float) -> None: ...

    def clear(self) -> None: ...


class Turn:
    def __init__(self, finished: int = 99) -> None:
        self.model = Model(finished)
        self.stop = CallTurnStop(turn_analyzer=self.model)  # type: ignore[arg-type]
        self.stop._task_manager = Tasks()  # type: ignore[assignment]
        self.over = 0

        async def ended(**_kw: Any) -> None:
            self.over += 1

        self.stop.report_user_turn_stopped = ended  # type: ignore[method-assign]

    async def says(self, *texts: str) -> None:
        await self.stop.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
        await self.stop.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2, timestamp=time.time()))
        for text in texts:
            await self.stop.process_frame(TranscriptionFrame(text, "", "", finalized=True))

    async def quiet(self, seconds: float) -> None:
        for _ in range(round(seconds / 0.02)):
            if self.over:
                return
            await self.stop.process_frame(InputAudioRawFrame(audio=bytes(640), sample_rate=16000, num_channels=1))


@pytest.mark.parametrize(("look", "after"), [(1, 0.0), (2, 0.16), (3, 0.3), (4, 0.5), (5, 0.7)])
async def test_the_turn_ends_at_the_first_look_that_finds_it_finished(look: int, after: float) -> None:
    turn = Turn(look)
    await turn.says("We make sweets.")
    await turn.quiet(2.0)
    assert (turn.over, turn.model.looks) == (1, look) and turn.model.quiet == pytest.approx(after, abs=0.021)


async def test_an_unfinished_sentence_gets_the_longest_wait() -> None:
    turn = Turn()
    await turn.says("My shop is called.")
    await turn.quiet(1.18)
    assert turn.over == 0 and turn.model.looks == 5
    await turn.quiet(0.1)
    assert turn.over == 1


async def test_nothing_ends_before_it_is_transcribed() -> None:
    turn = Turn(2)
    await turn.says()
    await turn.quiet(0.5)
    assert turn.over == 0 and turn.model.looks == 2
    await turn.stop.process_frame(TranscriptionFrame("We make sweets.", "", "", finalized=True))
    assert turn.over == 1


async def test_going_on_starts_the_looks_afresh() -> None:
    turn = Turn()
    await turn.says("So we")
    await turn.quiet(0.4)
    assert turn.model.looks == 3
    await turn.stop.process_frame(VADUserStartedSpeakingFrame(start_secs=0.2))
    await turn.quiet(0.4)
    assert turn.model.looks == 3  # not while they speak
    await turn.stop.process_frame(VADUserStoppedSpeakingFrame(stop_secs=0.2, timestamp=time.time()))
    await turn.quiet(0.2)
    assert turn.model.looks == 5 and turn.over == 0


async def test_words_that_say_it_all_need_no_second_look() -> None:
    turn = Turn()
    await turn.says("Who is this?")
    assert (turn.over, turn.model.looks) == (1, 1)


@pytest.mark.parametrize("text", [
    "Yes.", "Okay, bye.", "Thank you. Bye.", "Yes, tell me.", "No, I am not interested.", "What does it cost?",
    "ஆமா.", "ஆமா, சொல்லுங்க.", "யாரு பேசுறது", "வேண்டாம், எனக்கு interest இல்லை.", "Hello? கேக்குதா?",
    "हाँ।", "हाँ जी बोलिए।", "नहीं, नहीं चाहिए।", "Okay, thank you, bye.", "అవును.", "ಬೇಡ.", "വേണ്ട.", "না।", "ના.", "नको.",
])
def test_short_answers_and_questions_are_whole(text: str) -> None:
    assert said_it_all(text)


@pytest.mark.parametrize("text", [
    "", ".", "My shop is called.", "Yes, but.", "So we are usually open from.", "ஆமாம், ஆனால்.", "எங்க கடை பேரு வந்து.",
    "हाँ, लेकिन.", "हमारी दुकान का नाम।", "Okay, send it on WhatsApp.",
])
def test_a_full_stop_says_nothing(text: str) -> None:
    assert not said_it_all(text)
