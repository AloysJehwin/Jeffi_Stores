"""What the start of a call needs from Pipecat, mostly mixed into the speech services speech.py builds:

- Sarvam's two services connect in the background. Pipecat's setup() waits for the handshake, and the first words with
  it; here setup() starts it and returns, and whoever needs the socket waits for it. A refused connection is tried once
  more: nothing later on would connect the speech-to-text again, and the agent would stay deaf. Only a second refusal
  reaches `on_pipeline_error`: the first would count against a call that hears and speaks fine by then. (Azure's services
  don't wait for a handshake.)
- A line whose audio was made beforehand (greeting.py) plays from the text-to-speech service's own place, as its speech:
  the queue, interruptions, the transcript and the recording gate can't tell it from a line spoken live.
- A line that broke off is told from one that ended: to Pipecat's "bot stopped", and the recording gate, both are the same.
- Azure's voice makes a line that may not be interrupted to its end: Pipecat's service stops whatever it is making.
- Sarvam's voice makes each sentence as soon as the model has written it, not the reply as a whole at its end.
- ReplyHold, before the model, keeps a reply from starting ahead of the greeting, and from following a hello (or a "who is
  this?") the greeting has answered. While a change they asked for is made, a turn of only small words ("okay", "hmm") runs
  nothing either, and is taken out of the context (pipeline.drop_quiet_run).
- The speech-to-text writes our name as it is spelt (our_name.py) before anything reads what they said.
- CallVAD hears a hello right at the start, which Pipecat's voice detection can't.
"""

from __future__ import annotations

import asyncio
import base64
import json
import math
import time
from collections import deque
from collections.abc import AsyncGenerator, Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import numpy as np
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADState
from pipecat.frames.frames import (
    DataFrame,
    ErrorFrame,
    InterruptionFrame,
    LLMContextFrame,
    LLMContextUserTurnFrame,
    TranscriptionFrame,
    TTSAudioRawFrame,
    TTSStoppedFrame,
    VADUserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from websockets.protocol import State

from .greeting import LINE_RATE
from .log import get_logger, mask_text
from .our_name import respell

log = get_logger("voice.speech_services")

RETRY_S = 0.5  # between a refused connection and its second try

_Service: Any = object  # stands for the Pipecat service each of these is mixed into


class _BackgroundConnect(_Service):
    _in_setup = False
    _first_try = False  # in the first of setup()'s handshakes
    _opening: asyncio.Task[None] | None = None  # setup()'s connecting, while it lasts

    def _is_connected(self) -> bool:
        raise NotImplementedError

    async def _on_open(self) -> None:
        """The connecting is over, before anyone waiting for it goes on."""

    async def setup(self, setup: Any) -> None:
        self._in_setup = True
        try:
            await super().setup(setup)
        finally:
            self._in_setup = False

    async def _connect(self) -> None:
        if self._in_setup:
            self._opening = self.create_task(self._open())
            return
        if self._opening is not None:
            await self._opened()
            if self._is_connected():
                return
        await super()._connect()

    async def push_error(self, error_msg: str, *args: Any, **kw: Any) -> None:
        if self._first_try and asyncio.current_task() is self._opening:  # what another task reports isn't the connection
            log.warning("speech connection refused, trying once more", service=type(self).__name__, error=mask_text(str(error_msg))[:200])
            return
        await super().push_error(error_msg, *args, **kw)

    async def _open(self) -> None:
        try:
            self._first_try = True
            try:
                await super()._connect()
            finally:
                self._first_try = False
            if not self._is_connected():
                await asyncio.sleep(RETRY_S)
                await super()._connect()
            await self._on_open()
        finally:
            self._opening = None

    async def _opened(self, timeout: float | None = None) -> None:
        if self._opening is not None:
            await asyncio.wait({self._opening}, timeout=timeout)

    async def _disconnect(self) -> None:
        task, self._opening = self._opening, None
        if task is not None and task is not asyncio.current_task():
            await self.cancel_task(task)
        await super()._disconnect()


async def wait_connected(service: Any, timeout: float) -> bool:
    """Until a service that connects in the background has done so, or failed. False: it connects with its first line
    (Azure's), so there is nothing to wait for yet."""
    if not isinstance(service, _BackgroundConnect):
        return False
    await service._opened(timeout)
    return True


class _SttInBackground(_BackgroundConnect):
    """What is heard while the socket opens is kept and sent first, with the end-of-speech flushes in their places."""

    _service: Any  # the Pipecat class this is mixed into

    def __init__(self, **kw: Any) -> None:
        super().__init__(**kw)
        self._kept: deque[bytes | None] = deque()  # None: a flush

    def _is_connected(self) -> bool:
        return self._socket_client is not None

    async def run_stt(self, audio: bytes) -> AsyncGenerator[Any, None]:
        if self._opening is not None:  # waiting here would hold the audio back from the VAD as well
            self._kept.append(audio)
            yield None
            return
        async for f in super().run_stt(audio):
            yield f

    async def process_frame(self, frame: Any, direction: FrameDirection) -> None:
        if self._opening is None or not isinstance(frame, VADUserStoppedSpeakingFrame) or self._settings.vad_signals:
            await super().process_frame(frame, direction)
            return
        # Past the service's own flush, which would overtake the speech still kept.
        await super(self._service, self).process_frame(frame, direction)
        if self._opening is not None:
            self._kept.append(None)
        elif self._socket_client is not None:
            await self._socket_client.flush()

    async def cleanup(self) -> None:
        await self._disconnect()  # a call that ends before its pipeline started gets no stop or cancel
        await super().cleanup()

    async def _on_open(self) -> None:
        try:
            while self._kept:  # speech arriving meanwhile joins the end of it
                item = self._kept.popleft()
                if item is not None:
                    await self.process_generator(super().run_stt(item))
                elif self._socket_client is not None:
                    await self._socket_client.flush()
        except Exception as e:  # noqa: BLE001
            self._kept.clear()
            await self.push_error(error_msg=f"Error sending kept audio: {e}", exception=e)


class _TtsInBackground(_BackgroundConnect):
    def _is_connected(self) -> bool:
        ws = self._websocket
        return ws is not None and ws.state is State.OPEN

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Any, None]:
        await self._opened()  # the socket is open a moment before the voice settings have gone out on it
        async for f in super().run_tts(text, context_id):
            yield f


class _CallLines(_Service):
    """Speaks one line from audio made beforehand (greeting.ReadyAudio): no request, no connection, no characters. Tells which
    line the provider failed in, or went quiet in before it had ended it (`on_broken_off`)."""

    on_broken_off: Callable[[str], None] | None = None
    _ready: Any = None
    _ready_context: str | None = None

    def set_ready(self, audio: Any) -> None:
        self._ready = audio

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Any, None]:
        ready = self._ready
        if ready is None or text.strip() != ready.text.strip():
            async for f in super().run_tts(text, context_id):
                yield f
            return
        self._ready, self._ready_context = None, context_id
        yield TTSAudioRawFrame(audio=ready.pcm, sample_rate=LINE_RATE, num_channels=1, context_id=context_id)

    async def flush_audio(self, context_id: str | None = None) -> None:
        # The provider was sent nothing for this line; its answer to a flush could close the next one.
        if context_id is None or context_id != self._ready_context:
            await super().flush_audio(context_id)

    async def _push_audio_context_item(self, context_id: str, item: Any, playback: Any) -> None:
        if isinstance(item, ErrorFrame):  # Azure ends a line that failed like any other
            self._broke_off(context_id)
        await super()._push_audio_context_item(context_id, item, playback)

    async def _end_audio_context(self, context_id: str, playback: Any) -> None:
        # With no audio so far nothing has broken off: Azure's is still played when it comes, Sarvam's never does.
        if playback.stop_frame_due and playback.received_audio:
            self._broke_off(context_id)
        await super()._end_audio_context(context_id, playback)

    def _broke_off(self, context_id: str) -> None:
        if self.on_broken_off is not None:
            self.on_broken_off(context_id)


@dataclass
class WordsDoneFrame(DataFrame):
    """The reply has all its words; the arguments of its tools are still being written."""


class _WordsDone(_Service):
    """Speaks the last sentence of a reply at WordsDoneFrame. Pipecat holds one back until something follows it, or the reply
    ends."""

    async def process_frame(self, frame: Any, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if isinstance(frame, WordsDoneFrame) and (rest := await self._text_aggregator.flush()):
            await self._handle_aggregated_text(self._aggregated_text_frame(rest))


class _NoToolNames(_Service):
    """Leaves a sentence out that names a tool ("I'm putting that in with addDetails"), as a small model says now and then."""

    unspoken: tuple[str, ...] = ()

    async def _handle_aggregated_text(self, src_frame: Any, *context: Any) -> None:
        if not any(name in src_frame.text for name in self.unspoken):
            await super()._handle_aggregated_text(src_frame, *context)


class _SentenceBySentence(_Service):
    """Has Sarvam make each sentence at once. Left alone it holds a short first one back until the reply ends, up to 1.2 s
    later. It answers every flush with a `final`: audio belongs to the sentence whose turn it is, and a line ends with the
    `final` of its last one."""

    def __init__(self, **kw: Any) -> None:
        super().__init__(**kw)
        self._sending: str | None = None  # the line the text on its way belongs to
        self._asked: deque[str | None] = deque()  # the line of each sentence whose `final` is still to come
        self._written: set[str] = set()  # lines that have all their text

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Any, None]:
        self._sending = context_id
        async for f in super().run_tts(text, context_id):
            yield f

    async def _send_text(self, text: str) -> None:
        await super()._send_text(text)
        if self._websocket is not None and self._websocket.state is State.OPEN:
            self._asked.append(self._sending)
            await self._websocket.send(json.dumps({"type": "flush"}))

    async def flush_audio(self, context_id: str | None = None) -> None:
        """The line has all its text, and its sentences have had their flush."""
        if context_id in self._asked:
            self._written.add(context_id)
        elif context_id is not None:
            await self._finish(context_id)

    async def _finish(self, line: str) -> None:
        self._written.discard(line)
        if self.audio_context_available(line):
            await self.append_to_audio_context(line, TTSStoppedFrame(context_id=line))
            await self.remove_audio_context(line)

    async def _receive_messages(self) -> None:
        """Pipecat's own, but for whose audio it is and what a `final` ends."""
        async for message in self._get_websocket():
            if not isinstance(message, str):
                continue
            msg = json.loads(message)
            data = msg.get("data") or {}
            line = self._asked[0] if self._asked else self.get_active_audio_context_id()
            if msg.get("type") == "audio":
                await self.stop_ttfb_metrics()
                pcm = base64.b64decode(data["audio"])
                await self.append_to_audio_context(line, TTSAudioRawFrame(pcm, self.sample_rate, 1, context_id=line))
            elif msg.get("type") == "event" and data.get("event_type") == "final":
                if self._asked:
                    self._asked.popleft()
                if line in self._written and line not in self._asked:
                    await self._finish(line)
            elif msg.get("type") == "error":
                error = f"TTS Error: {data.get('message')}"
                await self.push_error(error_msg=error)
                await self.append_to_audio_context(line, ErrorFrame(error=error))

    async def _end_audio_context(self, context_id: str, playback: Any) -> None:
        """A line given up while Sarvam still owed a `final` must not claim the audio of the next one."""
        await super()._end_audio_context(context_id, playback)
        self._written.discard(context_id)
        self._asked = deque(line for line in self._asked if line != context_id)

    async def _disconnect(self) -> None:
        self._asked.clear()
        self._written.clear()
        await super()._disconnect()


class _MakesLinesWhole(_Service):
    """For a service whose own part in an interruption is to stop the line it is making (Azure's), also one that may not be
    interrupted: the greeting would lose its end, the recording notice, and pass for heard."""

    _service: Any  # the Pipecat class this is mixed into
    _making: str | None = None

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Any, None]:
        self._making = context_id
        try:
            async for f in super().run_tts(text, context_id):
                yield f
        finally:
            self._making = None

    async def _end_audio_context(self, context_id: str, playback: Any) -> None:
        line = self._tts_contexts.get(context_id) if context_id == self._making else None
        await super()._end_audio_context(context_id, playback)
        if line is not None and not line.interruptible and not playback.received_audio:
            self._tts_contexts[context_id] = line  # given up, but played when its audio comes: still not to be interrupted

    async def _handle_interruption(self, frame: InterruptionFrame, direction: FrameDirection) -> None:
        line = self._tts_contexts.get(self._making)
        if line is not None and not line.interruptible:
            await super(self._service, self)._handle_interruption(frame, direction)  # only what every service does
        else:
            await super()._handle_interruption(frame, direction)


class _Respelled(_Service):
    """Our name as it is spelt in what they said, before the model, the transcript or the turn-taking read it."""

    async def push_frame(self, frame: Any, direction: FrameDirection = FrameDirection.DOWNSTREAM) -> None:
        if isinstance(frame, TranscriptionFrame) and frame.text:
            frame.text = respell(frame.text)
        await super().push_frame(frame, direction)


@lru_cache(maxsize=None)
def stt_class(service: Any) -> Any:
    """Sarvam's speech-to-text service, connecting in the background."""
    return type(service.__name__, (_Respelled, _SttInBackground, service), {"_service": service})


@lru_cache(maxsize=None)
def respelled_class(service: Any) -> Any:
    """A speech-to-text service that only has our name spelt (Azure's)."""
    return type(service.__name__, (_Respelled, service), {"_service": service})


@lru_cache(maxsize=None)
def tts_class(service: Any, background: bool = False) -> Any:
    """A text-to-speech service that can play a ready line; `background` (Sarvam): it also connects in the background, and
    speaks sentence by sentence."""
    own = (_TtsInBackground, _SentenceBySentence) if background else (_MakesLinesWhole,)
    return type(service.__name__, (_CallLines, *own, _WordsDone, _NoToolNames, service), {"_service": service})


def said_so_far(context: Any) -> str | None:
    """All the caller's words in it when the last ones are theirs; None: the model is asked for something else (a note)."""
    messages = [m for m in context.messages if isinstance(m, dict)]
    if not messages or messages[-1].get("role") != "user":
        return None
    return " ".join(" ".join(str(m.get("content") or "") for m in messages if m.get("role") == "user").split())


class ReplyHold(FrameProcessor):
    """Between the user turn and the model: a reply waits until the greeting is heard (`release`), so the model never
    speaks first. One the greeting has given already (`answered`, asked with all they have said so far) isn't made at all,
    so the agent doesn't speak twice in a row. Nor is one `quiet` says to leave out, asked with the context and the user
    turn the run is for (None: a run for no turn of theirs)."""

    def __init__(
        self,
        answered: Callable[[str], bool] = lambda _said: False,
        quiet: Callable[[Any, Any], bool] = lambda _context, _turn: False,
        **kw: Any,
    ) -> None:
        super().__init__(**kw)
        self._answered = answered
        self._quiet = quiet
        self._holding = True
        self._held: LLMContextFrame | None = None
        self._turn: LLMContextUserTurnFrame | None = None  # written to the context, its run still to come

    async def process_frame(self, frame: Any, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if direction == FrameDirection.DOWNSTREAM and isinstance(frame, LLMContextUserTurnFrame):
            self._turn = frame
        elif direction == FrameDirection.DOWNSTREAM and isinstance(frame, LLMContextFrame):
            turn, self._turn = self._turn, None
            if self._quiet(frame.context, turn):
                return
            if self._holding:
                self._held = frame  # they all carry the one context, so the latest stands for the ones before
            elif self._wanted(frame):
                await self.push_frame(frame, direction)
            return
        if isinstance(frame, InterruptionFrame):
            self._held = None  # it would have cut the reply short too
        await self.push_frame(frame, direction)

    async def release(self) -> None:
        self._holding = False
        frame, self._held = self._held, None
        if frame is not None and self._wanted(frame):
            await self.push_frame(frame)

    def _wanted(self, frame: LLMContextFrame) -> bool:
        said = said_so_far(frame.context)
        return said is None or not self._answered(said)


class CallVAD(SileroVADAnalyzer):
    """The call's voice detection. Its events come as before; `on_window` also gets each window as it is judged, on the same
    two thresholds. Pipecat reads no loudness from the first 0.4 s of a line and then climbs to its threshold, so no event
    can come in the first 0.7 s, and a short hello there gets none at all."""

    on_window: Callable[[bool, float], None] | None = None

    def __init__(self, **kw: Any) -> None:
        super().__init__(**kw)
        self._judged: list[bool] = []

    def voice_confidence(self, buffer: bytes) -> float:
        confidence = super().voice_confidence(buffer)
        self._judged.append(bool(confidence >= self.params.confidence) and loudness(buffer) >= self.params.min_volume)
        return confidence

    async def analyze_audio(self, buffer: bytes) -> VADState:
        state = await super().analyze_audio(buffer)
        judged, self._judged = self._judged, []
        if self.on_window is not None:
            now = time.monotonic()
            for voice in judged:
                self.on_window(voice, now)
        return state


def loudness(pcm: bytes) -> float:
    """On the scale of the VAD's `min_volume`: 0 at -110 dB, 1 at -10 dB."""
    power = float(np.mean((np.frombuffer(pcm, np.int16) / 32768.0) ** 2))
    return (10 * math.log10(power) + 110) / 100 if power > 0 else 0.0
