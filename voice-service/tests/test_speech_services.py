"""The speech services as a call uses them: Sarvam's connect while the call goes on, and a line made beforehand plays from
the text-to-speech service's own place; and the call's voice detection. Stand-ins carry the few Pipecat names the services
lean on; the last test checks the pinned classes still have them. test_whole_call.py runs the real classes in a whole call."""

import asyncio
import base64
import json
import time
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams, VADState
from pipecat.frames.frames import (
    ErrorFrame,
    InterruptionFrame,
    LLMContextFrame,
    LLMContextUserTurnFrame,
    TranscriptionFrame,
    TTSAudioRawFrame,
    TTSSpeakFrame,
    TTSStoppedFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.frame_processor import FrameDirection
from websockets.protocol import State

from voice_service import speech_services
from voice_service.greeting import ReadyAudio
from voice_service.speech_services import CallVAD, ReplyHold, WordsDoneFrame, respelled_class, stt_class, tts_class, wait_connected

DOWN = FrameDirection.DOWNSTREAM
PCM = b"\x01\x00" * 80


@pytest.fixture(autouse=True)
def at_once(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(speech_services, "RETRY_S", 0)


class FakeService:
    """A Pipecat websocket service: setup() connects, and the handshake ends when `answers` is set."""

    def __init__(self) -> None:
        self.answers = asyncio.Event()
        self.refusals = 0  # how many handshakes are refused first
        self.handshakes = 0
        self.errors: list[str] = []

    def create_task(self, coro: Any) -> asyncio.Task[Any]:
        return asyncio.ensure_future(coro)

    async def cancel_task(self, task: asyncio.Task[Any]) -> None:
        task.cancel()
        await asyncio.wait({task})

    async def push_error(self, error_msg: str, exception: Exception | None = None) -> None:
        self.errors.append(error_msg)

    async def process_generator(self, frames: Any) -> None:
        async for _ in frames:
            pass

    async def setup(self, _setup: Any) -> None:
        await self._connect()

    async def _connect(self) -> None:
        self.handshakes += 1
        await self.answers.wait()
        if self.refusals:
            self.refusals -= 1
            await self.push_error("Failed to connect")
        else:
            self.connected()

    async def _disconnect(self) -> None:
        pass

    def connected(self) -> None:
        raise NotImplementedError


class FakeStt(FakeService):
    def __init__(self) -> None:
        super().__init__()
        self._settings = SimpleNamespace(vad_signals=False)
        self._socket_client: Any = None
        self.passed: list[Any] = []
        self.sent: list[Any] = []

    def connected(self) -> None:
        async def flush() -> None:
            self.sent.append("flush")

        self._socket_client = SimpleNamespace(flush=flush)

    async def run_stt(self, audio: bytes) -> Any:
        if self._socket_client is not None:
            self.sent.append(audio)
        yield None

    async def process_frame(self, frame: Any, _direction: FrameDirection) -> None:
        self.passed.append(frame)

    async def cleanup(self) -> None:
        pass


class SarvamStt(FakeStt):
    """The flush at the end of speech is Sarvam's own, on top of what every speech-to-text service does with a frame."""

    async def process_frame(self, frame: Any, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if isinstance(frame, VADUserStoppedSpeakingFrame) and self._socket_client:
            await self._socket_client.flush()


class SarvamTts(FakeService):
    def __init__(self) -> None:
        super().__init__()
        self._websocket: Any = None
        self.asked: list[str] = []
        self.flushed: list[str | None] = []
        self.sent: list[str] = []
        self.lines: dict[str, list[Any]] = {}  # what has come for each, None at its end

    def connected(self) -> None:
        async def send(message: str) -> None:
            self.sent.append(json.loads(message)["type"])

        self._websocket = SimpleNamespace(state=State.OPEN, send=send)

    async def run_tts(self, text: str, context_id: str) -> Any:
        if self._websocket is None:
            await self._connect()
        self.lines.setdefault(context_id, [])
        await self._send_text(text)
        yield None

    async def _send_text(self, text: str) -> None:
        self.asked.append(text)
        self.sent.append("text")

    async def flush_audio(self, context_id: str | None = None) -> None:
        self.flushed.append(context_id)

    def audio_context_available(self, line: str) -> bool:
        return line in self.lines and None not in self.lines[line]

    async def append_to_audio_context(self, line: str, frame: Any) -> None:
        if self.audio_context_available(line):
            self.lines[line].append(frame)

    async def remove_audio_context(self, line: str) -> None:
        self.lines[line].append(None)

    async def cleanup(self) -> None:
        await self._disconnect()


class AnyTts(SarvamTts):
    """With what every text-to-speech service does at an interruption."""

    def __init__(self) -> None:
        super().__init__()
        self._tts_contexts: dict[str, Any] = {}
        self.did: list[str] = []

    async def _handle_interruption(self, _frame: Any, _direction: FrameDirection) -> None:
        self.did.append("lines dropped")


class AzureTts(AnyTts):
    """Azure's stops the line it is making on top of that, and a line takes as long as the provider needs for it."""

    async def run_tts(self, text: str, context_id: str) -> Any:
        await self.answers.wait()
        yield None

    async def _handle_interruption(self, frame: Any, direction: FrameDirection) -> None:
        await super()._handle_interruption(frame, direction)
        self.did.append("stopped")


@pytest.fixture(params=["stt", "tts"])
def service(request: pytest.FixtureRequest) -> Any:
    return stt_class(SarvamStt)() if request.param == "stt" else tts_class(SarvamTts, background=True)()


async def say(tts: Any, text: str, context_id: str = "c1") -> list[Any]:
    return [f async for f in tts.run_tts(text, context_id)]


async def hear(stt: Any, *heard: Any) -> None:
    """Audio, or the end of speech, as the pipeline hands them to the service."""
    for item in heard:
        if isinstance(item, bytes):
            await stt.process_generator(stt.run_stt(item))
        else:
            await stt.process_frame(item, DOWN)


# ── connecting while the call goes on ──


async def test_setup_does_not_wait_for_the_handshake_and_there_is_only_one(service: Any) -> None:
    await asyncio.wait_for(service.setup(None), 1)
    needs_it = asyncio.ensure_future(service._connect())
    await asyncio.sleep(0.01)
    assert not needs_it.done()
    service.answers.set()
    await asyncio.wait_for(needs_it, 1)
    assert service.handshakes == 1 and service._is_connected()


@pytest.mark.parametrize("refusals", [1, 2])
async def test_a_refused_connection_is_tried_once_more_before_it_is_reported(service: Any, refusals: int) -> None:
    service.refusals = refusals
    await service.setup(None)
    service.answers.set()
    await service._opened()
    assert service.handshakes == 2 and service.errors == ["Failed to connect"] * (refusals - 1)
    assert service._is_connected() is (refusals == 1)
    await service.push_error("Lost")  # any later one
    assert service.errors[-1] == "Lost"
    await service._connect()  # whoever needs it next tries again
    assert service._is_connected()


async def test_an_error_that_is_not_the_connections_is_reported_at_once(service: Any) -> None:
    service.refusals = 1
    await service.setup(None)
    await asyncio.sleep(0)  # the first handshake is under way
    await service.push_error("Error processing frame")  # from the task that hands the service its frames
    assert service.errors == ["Error processing frame"]
    service.answers.set()
    await service._opened()
    assert service.errors == ["Error processing frame"] and service._is_connected()  # the refusal stayed quiet


async def test_the_greeting_can_wait_for_the_connection_but_not_for_ever(service: Any) -> None:
    await service.setup(None)
    assert await asyncio.wait_for(wait_connected(service, 0.01), 1)
    assert not service._is_connected()
    waiting = asyncio.ensure_future(wait_connected(service, 30))
    await asyncio.sleep(0.01)
    assert not waiting.done()
    service.answers.set()
    assert await asyncio.wait_for(waiting, 1)
    assert service._is_connected()
    assert not await asyncio.wait_for(wait_connected(object(), 30), 1)  # Azure's: it connects with its first line


async def test_what_is_heard_while_a_connection_is_refused_is_not_lost() -> None:
    stt = stt_class(SarvamStt)()
    stt.refusals = 1
    await stt.setup(None)
    await hear(stt, b"hel", b"lo")
    stt.answers.set()
    await stt._opened()
    assert stt.sent == [b"hel", b"lo"]


async def test_a_call_over_before_the_handshake_drops_it(service: Any) -> None:
    await service.setup(None)
    await asyncio.sleep(0)
    handshake = service._opening
    await service.cleanup()
    assert handshake.cancelled() and service.errors == [] and not service._is_connected()


async def test_what_is_heard_meanwhile_is_sent_first_with_the_ends_of_speech_in_their_places() -> None:
    stt, end = stt_class(SarvamStt)(), VADUserStoppedSpeakingFrame()
    await stt.setup(None)
    await hear(stt, b"hel", b"lo", end, b"who")
    assert stt.sent == [] and stt.passed == [end]  # the turn doesn't wait for the socket
    stt.answers.set()
    await stt._opened()
    assert stt.sent == [b"hel", b"lo", "flush", b"who"]
    await hear(stt, b"is it", end)
    assert stt.sent[4:] == [b"is it", "flush"]


async def test_what_the_speech_to_text_writes_has_our_name_spelt() -> None:
    class Heard(SarvamStt):
        async def push_frame(self, frame: Any, _direction: FrameDirection = DOWN) -> None:
            self.passed.append(frame)

    for stt in (stt_class(Heard)(), respelled_class(Heard)()):  # Sarvam's, and Azure's
        for said in ("You said F C store?", "Is this the Apple store?"):
            await stt.push_frame(TranscriptionFrame(said, "", ""))
        assert [f.text for f in stt.passed] == ["You said Jeffi Stores?", "Is this the Apple store?"]


async def test_speech_that_comes_while_the_kept_is_sent_goes_behind_it() -> None:
    class Slow(SarvamStt):
        async def run_stt(self, audio: bytes) -> Any:
            async for f in super().run_stt(audio):
                yield f
            if audio == b"one":
                await hear(self, b"three")  # self: the class the call uses

    stt = stt_class(Slow)()
    await stt.setup(None)
    await hear(stt, b"one", b"two")
    stt.answers.set()
    await stt._opened()
    assert stt.sent == [b"one", b"two", b"three"]


async def test_kept_speech_that_cannot_be_sent_is_reported() -> None:
    class Broken(SarvamStt):
        async def run_stt(self, audio: bytes) -> Any:
            raise ConnectionError("gone")
            yield None

    stt = stt_class(Broken)()
    await stt.setup(None)
    await hear(stt, b"one", b"two")
    stt.answers.set()
    await stt._opened()
    assert stt.errors == ["Error sending kept audio: gone"]


async def test_a_line_spoken_live_waits_for_the_handshake_of_setup() -> None:
    tts = tts_class(SarvamTts, background=True)()
    await tts.setup(None)
    line = asyncio.ensure_future(say(tts, "Hello"))
    await asyncio.sleep(0.01)
    assert tts.asked == [] and not line.done()
    tts.answers.set()
    await asyncio.wait_for(line, 1)
    assert tts.asked == ["Hello"] and tts.handshakes == 1


# ── a line made beforehand ──


@pytest.mark.parametrize("background", [True, False], ids=["sarvam", "azure"])
async def test_a_ready_line_plays_once_and_asks_the_provider_nothing(background: bool) -> None:
    tts = tts_class(SarvamTts, background)()
    if background:
        await tts.setup(None)  # and its handshake never ends
    tts.set_ready(ReadyAudio("Hello there. ", "sarvam", PCM))
    (frame,) = await asyncio.wait_for(say(tts, "Hello there."), 1)
    await tts.flush_audio("c1")
    assert isinstance(frame, TTSAudioRawFrame)
    assert (frame.audio, frame.sample_rate, frame.num_channels, frame.context_id) == (PCM, 8000, 1, "c1")
    assert tts.asked == [] and tts.flushed == []
    tts.answers.set()
    await say(tts, "Hello there.", "c2")
    await tts.flush_audio("c2")
    assert tts.asked == ["Hello there."] and (list(tts._asked) if background else tts.flushed) == ["c2"]


# ── sentence by sentence ──


class SocketTts(SarvamTts):
    """With Sarvam's end of the socket: `answers_with` is what it sends."""

    sample_rate = 8000

    def __init__(self) -> None:
        super().__init__()
        self.answers.set()
        self.coming: list[dict[str, Any]] = []

    def _get_websocket(self) -> Any:
        async def messages() -> Any:
            for m in self.coming:
                yield json.dumps(m)

        return messages()

    async def answers_with(self, *messages: dict[str, Any]) -> None:
        self.coming = list(messages)
        await self._receive_messages()

    def get_active_audio_context_id(self) -> str | None:
        return next((line for line in self.lines if self.audio_context_available(line)), None)

    async def stop_ttfb_metrics(self) -> None:
        pass

    async def _end_audio_context(self, context_id: str, _playback: Any) -> None:
        self.lines[context_id].append(None)


FINAL = {"type": "event", "data": {"event_type": "final"}}


def sound(pcm: bytes = PCM) -> dict[str, Any]:
    return {"type": "audio", "data": {"audio": base64.b64encode(pcm).decode()}}


def heard(tts: Any, line: str) -> list[Any]:
    return [f.audio if isinstance(f, TTSAudioRawFrame) else type(f).__name__ if f else None for f in tts.lines[line]]


async def test_each_sentence_is_made_at_once_and_the_line_ends_with_the_last() -> None:
    tts = tts_class(SocketTts, background=True)()
    await say(tts, "Super!")
    assert tts.sent == ["text", "flush"]
    await tts.answers_with(sound(b"\x01\x00"), FINAL)  # while the model still writes the rest
    assert heard(tts, "c1") == [b"\x01\x00"]
    await say(tts, "Where is your shop?")
    await tts.flush_audio("c1")  # the reply has ended; no flush of its own
    assert tts.sent == ["text", "flush"] * 2 and tts.flushed == [] and None not in heard(tts, "c1")
    await tts.answers_with(sound(b"\x02\x00"), FINAL)
    assert heard(tts, "c1") == [b"\x01\x00", b"\x02\x00", "TTSStoppedFrame", None]


async def test_a_line_whose_sentences_are_all_made_ends_with_its_reply() -> None:
    tts = tts_class(SocketTts, background=True)()
    await say(tts, "Super!")
    await tts.answers_with(sound(), FINAL)
    await tts.flush_audio("c1")
    assert heard(tts, "c1") == [PCM, "TTSStoppedFrame", None]


async def test_late_audio_of_a_line_that_is_gone_is_not_the_next_ones() -> None:
    tts = tts_class(SocketTts, background=True)()
    await say(tts, "Super!")
    tts.lines["c1"].append(None)  # they spoke before a sound of it, so the connection stays
    await say(tts, "Yes?", "c2")
    await tts.flush_audio("c2")
    await tts.answers_with(sound(b"\x01\x00"), FINAL, sound(b"\x02\x00"), FINAL)
    assert heard(tts, "c1") == [None] and heard(tts, "c2") == [b"\x02\x00", "TTSStoppedFrame", None]


async def test_a_sentence_sarvam_never_ends_does_not_take_the_next_lines_audio() -> None:
    tts = tts_class(SocketTts, background=True)()
    await say(tts, "Super!")
    await tts._end_audio_context("c1", SimpleNamespace(stop_frame_due=True, received_audio=False))  # given up after 3 s
    await say(tts, "Yes?", "c2")
    await tts.flush_audio("c2")
    await tts.answers_with(sound(), FINAL)
    assert heard(tts, "c2") == [PCM, "TTSStoppedFrame", None]


async def test_a_new_connection_owes_nothing() -> None:
    tts = tts_class(SocketTts, background=True)()
    await say(tts, "Super!")
    await tts.flush_audio("c1")
    await tts._disconnect()
    assert not tts._asked and not tts._written


async def test_an_error_from_sarvam_is_reported_in_its_line() -> None:
    tts = tts_class(SocketTts, background=True)()
    await say(tts, "Super!")
    await tts.answers_with({"type": "error", "data": {"message": "no such voice"}})
    assert tts.errors == ["TTS Error: no such voice"] and heard(tts, "c1") == ["ErrorFrame"]


@pytest.mark.parametrize("background", [True, False], ids=["sarvam", "azure"])
async def test_the_last_sentence_does_not_wait_for_the_tools_arguments(background: bool) -> None:
    said: list[str] = []

    class Holds(SarvamTts):
        """Pipecat's own aggregator: a sentence is out once something follows it."""

        def __init__(self) -> None:
            super().__init__()
            self._text_aggregator = SimpleNamespace(flush=self.rest)
            self.held: str | None = "Where is your shop?"

        async def rest(self) -> str | None:
            held, self.held = self.held, None
            return held

        async def process_frame(self, _frame: Any, _direction: FrameDirection) -> None:
            pass

        def _aggregated_text_frame(self, text: str) -> str:
            return text

        async def _handle_aggregated_text(self, text: str) -> None:
            said.append(text)

    tts = tts_class(Holds, background)()
    await tts.process_frame(TTSStoppedFrame(), DOWN)
    assert said == []
    await tts.process_frame(WordsDoneFrame(), DOWN)
    await tts.process_frame(WordsDoneFrame(), DOWN)
    assert said == ["Where is your shop?"]


async def test_a_sentence_that_names_a_tool_is_not_spoken() -> None:
    said: list[str] = []

    class Hears(SarvamTts):
        async def _handle_aggregated_text(self, src_frame: Any, _context: str | None = None) -> None:
            said.append(src_frame.text)

    tts = tts_class(Hears, background=True)()
    tts.unspoken = ("addDetails",)
    for text in ("I'm putting that in with addDetails.", "When do you open?"):
        await tts._handle_aggregated_text(SimpleNamespace(text=text))
    assert said == ["When do you open?"]


async def test_other_words_are_spoken_live_and_leave_the_ready_line() -> None:
    tts = tts_class(SarvamTts)()
    tts.answers.set()
    tts.set_ready(ReadyAudio("Hello there.", "azure", PCM))
    assert await say(tts, "Sorry, one moment.") == [None] and tts.asked == ["Sorry, one moment."]
    (frame,) = await say(tts, "Hello there.", "c2")
    assert frame.audio == PCM and tts.asked == ["Sorry, one moment."]


@pytest.mark.parametrize(("due", "audio"), [(True, True), (True, False), (False, True)], ids=["went quiet", "no audio yet", "ended"])
async def test_a_line_that_went_quiet_is_told_from_one_that_ended_or_has_not_begun(due: bool, audio: bool) -> None:
    done: list[str] = []

    class Plays(SarvamTts):
        async def _end_audio_context(self, context_id: str, _playback: Any) -> None:
            done.append(context_id)

    tts = tts_class(Plays)()
    playback = SimpleNamespace(stop_frame_due=due, received_audio=audio)
    await tts._end_audio_context("c1", playback)  # nobody asked to know
    tts.on_broken_off = lambda line: done.append(f"{line} broke off")
    await tts._end_audio_context("c2", playback)
    assert done == (["c1", "c2 broke off", "c2"] if due and audio else ["c1", "c2"])


async def test_a_line_that_fails_is_told_before_the_error_goes_on() -> None:
    done: list[Any] = []

    class Plays(AzureTts):
        async def _push_audio_context_item(self, _context_id: str, item: Any, _playback: Any) -> None:
            done.append(item)

    tts = tts_class(Plays)()
    tts.on_broken_off = lambda line: done.append(f"{line} broke off")
    audio, error = TTSAudioRawFrame(PCM, 8000, 1, context_id="c1"), ErrorFrame(error="cancelled")
    for item in (audio, error):
        await tts._push_audio_context_item("c1", item, None)
    assert done == [audio, "c1 broke off", error]


@pytest.mark.parametrize("interruptible", [True, False])
async def test_an_interruption_leaves_a_line_that_may_not_be_cut_in_the_making(interruptible: bool) -> None:
    tts = tts_class(AzureTts)()
    tts._tts_contexts["c1"] = SimpleNamespace(interruptible=interruptible)
    line = asyncio.ensure_future(say(tts, "Hello"))
    await asyncio.sleep(0)
    await tts._handle_interruption(InterruptionFrame(), DOWN)
    assert tts.did == (["lines dropped", "stopped"] if interruptible else ["lines dropped"])
    tts.answers.set()
    await line
    await tts._handle_interruption(InterruptionFrame(), DOWN)  # it is all made, and only plays on
    assert tts.did[-1] == "stopped"


@pytest.mark.parametrize(("interruptible", "audio", "kept"), [(False, False, True), (True, False, False), (False, True, False)])
async def test_a_line_given_up_before_its_audio_came_still_may_not_be_cut(interruptible: bool, audio: bool, kept: bool) -> None:
    class Plays(AzureTts):
        async def _end_audio_context(self, context_id: str, _playback: Any) -> None:
            self._tts_contexts.pop(context_id, None)

    tts, playback = tts_class(Plays)(), SimpleNamespace(stop_frame_due=True, received_audio=audio)
    line = tts._tts_contexts["c1"] = SimpleNamespace(interruptible=interruptible)
    making = asyncio.ensure_future(say(tts, "Hello"))
    await asyncio.sleep(0)
    await tts._end_audio_context("c1", playback)
    assert tts._tts_contexts == ({"c1": line} if kept else {})
    tts.answers.set()
    await making
    await tts._end_audio_context("c1", playback)  # it is over
    assert tts._tts_contexts == {}


# ── the model after the greeting ──


def reply_hold(**kw: Any) -> tuple[ReplyHold, list[Any]]:
    hold, out = ReplyHold(enable_direct_mode=True, **kw), []

    async def push(frame: Any, _direction: FrameDirection = DOWN) -> None:
        out.append(frame)

    hold.push_frame = push  # type: ignore[method-assign]
    return hold, out


async def test_a_reply_waits_until_the_greeting_is_heard() -> None:
    hold, out = reply_hold()
    first, latest, later = (LLMContextFrame(LLMContext()) for _ in range(3))
    line = TTSSpeakFrame("x")
    for f in (first, line, latest):
        await hold.process_frame(f, DOWN)
    assert out == [line]
    await hold.release()
    await hold.process_frame(later, DOWN)
    assert [f.id for f in out] == [line.id, latest.id, later.id]  # one reply for all that was said before


async def test_a_reply_that_an_interruption_would_have_cut_is_not_kept() -> None:
    hold, out = reply_hold()
    cut = InterruptionFrame()
    await hold.process_frame(LLMContextFrame(LLMContext()), DOWN)
    await hold.process_frame(cut, DOWN)
    await hold.release()
    assert out == [cut]


def asked_after(*messages: tuple[str, str]) -> LLMContextFrame:
    """The model is asked for its next words, after these."""
    return LLMContextFrame(LLMContext(messages=[{"role": role, "content": text} for role, text in messages]))  # type: ignore[misc]


async def test_what_the_greeting_has_answered_gets_no_reply_from_the_model() -> None:
    told: list[str] = []

    def answered(said: str) -> bool:
        told.append(said)
        return said == "Hello?"

    hold, out = reply_hold(answered=answered)
    start = [("developer", "It has connected."), ("assistant", "Good morning! Is this Kumar Stores?")]
    hello, more = ("user", "Hello? "), ("user", " Yes,  speaking.")
    await hold.process_frame(asked_after(*start, hello), DOWN)
    await hold.release()
    await hold.process_frame(asked_after(*start, hello), DOWN)
    assert out == [] and told == ["Hello?", "Hello?"]  # neither the one that waited nor one that comes as it plays
    note, reply = asked_after(*start, hello, ("developer", "They are silent.")), asked_after(*start, hello, more)
    await hold.process_frame(note, DOWN)
    await hold.process_frame(reply, DOWN)
    assert out == [note, reply] and told[2:] == ["Hello? Yes, speaking."]


async def test_a_run_that_quiet_leaves_out_does_not_reach_the_model() -> None:
    asked: list[tuple[Any, str | None]] = []

    def quiet(context: Any, turn: Any) -> bool:
        asked.append((context, turn.text if turn else None))
        return turn is not None and turn.text == "Okay."

    hold, out = reply_hold(quiet=quiet)
    await hold.release()
    okay, question = (LLMContextUserTurnFrame(text=t, timestamp="t") for t in ("Okay.", "How long?"))
    first, second, note = asked_after(("user", "Okay.")), asked_after(("user", "How long?")), asked_after(("developer", "x"))
    for f in (okay, first, question, second, note):
        await hold.process_frame(f, DOWN)
    assert out == [okay, question, second, note]  # the turns go on: only the run for "Okay." stops here
    assert [(c, t) for c, t in asked] == [(first.context, "Okay."), (second.context, "How long?"), (note.context, None)]


# ── a hello right at the start ──


async def test_the_voice_detection_tells_of_a_hello_that_its_own_events_miss(monkeypatch: pytest.MonkeyPatch) -> None:
    def window(peak: int) -> bytes:
        return np.array(([peak] * 16 + [-peak] * 16) * 16, np.int16).tobytes()

    monkeypatch.setattr(SileroVADAnalyzer, "voice_confidence", lambda _vad, audio: 0.9 if any(audio) else 0.1)
    told: list[tuple[bool, float]] = []
    vad = CallVAD(params=VADParams(start_secs=0.2, stop_secs=0.48))
    vad.on_window = lambda voice, at: told.append((voice, at))
    vad.set_sample_rate(16000)
    line = window(8000) * 10 + window(60) * 5 + window(0) * 5  # 0.32 s of speech, someone far away, nobody
    before = time.monotonic()
    states = {await vad.analyze_audio(line[i : i + 640]) for i in range(0, len(line), 640)}
    await vad.cleanup()
    assert [voice for voice, _ in told] == [True] * 10 + [False] * 10
    assert all(before <= at <= time.monotonic() for _, at in told)
    assert states == {VADState.QUIET}  # should this change, the greeting could go by Pipecat's events


# ── the pinned Pipecat ──


def test_the_pinned_services_still_have_what_this_leans_on() -> None:
    from pipecat.services.azure.stt import AzureSTTService
    from pipecat.services.azure.tts import AzureTTSService
    from pipecat.services.sarvam.stt import SarvamSTTService
    from pipecat.services.sarvam.tts import SarvamTTSService
    from pipecat.services.tts_service import _AudioContextPlayback

    connects = {"setup", "cleanup", "_connect", "_disconnect", "create_task", "cancel_task", "push_error"}
    speaks = {"run_tts", "flush_audio", "_push_audio_context_item", "_end_audio_context", "_handle_interruption", "process_frame"}
    speaks |= {"_handle_aggregated_text", "_aggregated_text_frame"}
    in_sentences = {"_send_text", "_receive_messages", "_get_websocket", "get_active_audio_context_id", "audio_context_available"}
    in_sentences |= {"append_to_audio_context", "remove_audio_context", "stop_ttfb_metrics"}
    stt = stt_class(SarvamSTTService)(api_key="sarvam-test")
    tts = tts_class(SarvamTTSService, background=True)(api_key="sarvam-test")
    for of, names in (
        (SarvamSTTService, connects | {"run_stt", "process_frame", "process_generator", "push_frame"}),
        (AzureSTTService, {"push_frame"}),
        (SarvamTTSService, connects | speaks | in_sentences),
        (AzureTTSService, speaks | {"_construct_ssml"}),
    ):
        assert {n for n in names if not callable(getattr(of, n, None))} == set(), of.__name__
    assert type(stt).__name__ == "SarvamSTTService" and not stt._is_connected() and hasattr(stt._settings, "vad_signals")
    assert type(tts).__name__ == "SarvamTTSService" and not tts._is_connected() and tts._tts_contexts == {}
    assert callable(tts._text_aggregator.flush)
    assert "_handle_interruption" in vars(AzureTTSService)  # else _MakesLinesWhole can go
    playback = _AudioContextPlayback()
    assert stt.is_usable is True and tts.is_usable is True and playback.stop_frame_due is playback.received_audio is False
