"""Client for the AI gateway's realtime voice socket (infra/docs/plans/AI_GATEWAY_REALTIME.md §2, Live).

GET /v1/ws/live?provider=&model=&namespace=platform with the gateway token as a Bearer header (never in the URL), then
`start` -> `ready`. Up: binary PCM16LE at inputRate, JSON text / tool_result / audio_end / close. Down: binary PCM16LE
at 24 kHz, JSON transcript / tool_call / tool_cancel / interrupted / turn_complete / usage / resumed / error / closed.
Voice-service never talks to a provider directly: the gateway holds the keys, meters and prices the session.
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlencode

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

from .log import get_logger

log = get_logger("voice.live")

OUTPUT_RATE = 24000
TEXT_MAX = 9000  # the gateway takes up to 10 000 characters
STAY_S = 20.0  # it ends a session that hears nothing from us for a minute
STAY_TIMES = 6  # two minutes, longer than any phone rings: a session nobody takes or closes still ends
# The gateway's close codes; anything else (or a lost connection) is an upstream error.
CLOSE_REASONS = {
    1000: "normal",
    1001: "gateway_shutdown",
    1009: "message_too_big",
    1011: "internal_error",
    4400: "bad_request",
    4402: "budget_exhausted",
    4408: "timeout",
    4409: "provider_inactive",
    4429: "upstream_rate_limited",
    4502: "upstream_error",
    4503: "slow_consumer",
    4504: "session_time_limit",
}
# A refused handshake without a JSON body: the code by HTTP status.
STATUS_CODES = {400: "bad_request", 401: "unauthorized", 404: "not_found", 409: "provider_inactive", 503: "not_configured"}


def close_reason(code: int | None) -> str:
    if code is None or code == 1006:
        return "connection_lost"
    return CLOSE_REASONS.get(code, "upstream_error")


def live_url(base: str, provider: str, model: str) -> str:
    """http(s) gateway base -> ws(s) Live endpoint."""
    b = base.rstrip("/")
    if b.startswith("https://"):
        b = "wss://" + b[len("https://") :]
    elif b.startswith("http://"):
        b = "ws://" + b[len("http://") :]
    return f"{b}/v1/ws/live?{urlencode({'provider': provider, 'model': model, 'namespace': 'platform'})}"


class LiveRefused(Exception):
    """The gateway would not open a session: a refused handshake, an error before `ready`, or no `ready` in time."""

    def __init__(self, code: str, status: int | None = None, message: str = "") -> None:
        super().__init__(f"{code} ({status})" if status else code)
        self.code = code
        self.status = status
        self.message = message


@dataclass
class LiveReady:
    session_id: str
    provider: str
    model: str
    input_rate: int
    output_rate: int
    max_seconds: int
    idle_seconds: int


@dataclass
class LiveClient:
    url: str
    token: str
    # The caller is on the line: a slow gateway falls back to the pipeline rather than leave them in silence.
    open_timeout_s: float = 3.0
    ready_timeout_s: float = 5.0
    ws: ClientConnection | None = None
    ready: LiveReady | None = None
    close_code: int | None = None  # from `closed`, else the socket's own
    final_usage: dict[str, Any] | None = None
    errors: list[str] = field(default_factory=list)  # `error` codes the gateway sent

    async def connect(self, start: dict[str, Any]) -> LiveReady:
        try:
            self.ws = await connect(
                self.url,
                additional_headers={"Authorization": f"Bearer {self.token}"},
                open_timeout=self.open_timeout_s,
                max_size=2**20,
                compression=None,
                proxy=None,
            )
        except InvalidStatus as e:
            raise refused(e.response.status_code, bytes(e.response.body or b"")) from None
        except (OSError, TimeoutError) as e:
            raise LiveRefused("unreachable", message=type(e).__name__) from None
        try:
            await self.ws.send(json.dumps({"type": "start", **start}))
            while True:
                raw = await asyncio.wait_for(self.ws.recv(), self.ready_timeout_s)
                if isinstance(raw, bytes):
                    continue
                msg = parse(raw)
                kind = msg.get("type") if msg else None
                if kind == "ready":
                    self.ready = LiveReady(
                        session_id=str(msg.get("sessionId") or ""),
                        provider=str(msg.get("provider") or ""),
                        model=str(msg.get("model") or ""),
                        input_rate=int(msg.get("inputRate") or start.get("inputRate") or 16000),
                        output_rate=int(msg.get("outputRate") or OUTPUT_RATE),
                        max_seconds=int(msg.get("maxSeconds") or 0),
                        idle_seconds=int(msg.get("idleSeconds") or 0),
                    )
                    return self.ready
                if kind == "error":
                    raise LiveRefused(str(msg.get("code") or "error"), message=str(msg.get("message") or "")[:200])
                if kind == "closed":
                    raise LiveRefused(close_reason(as_int(msg.get("code"))))
        except (LiveRefused, asyncio.CancelledError):
            await self.abort()
            raise
        except TimeoutError:
            await self.abort()
            raise LiveRefused("ready_timeout") from None
        except ConnectionClosed as e:
            raise LiveRefused(close_reason(e.rcvd.code if e.rcvd else None)) from None

    async def send_audio(self, pcm: bytes) -> None:
        """Awaits the socket: a slow gateway slows the sender, nothing piles up here."""
        if self.ws is not None:
            await self.ws.send(pcm)

    async def send(self, msg: dict[str, Any]) -> None:
        if self.ws is not None:
            await self.ws.send(json.dumps(msg))

    async def text(self, text: str) -> None:
        await self.send({"type": "text", "text": text[:TEXT_MAX]})

    async def tool_result(self, call_id: str, name: str, result: Any, scheduling: str | None = None) -> None:
        msg: dict[str, Any] = {"type": "tool_result", "id": call_id, "name": name, "result": result}
        if scheduling:
            msg["scheduling"] = scheduling
        await self.send(msg)

    async def messages(self) -> AsyncIterator[bytes | dict[str, Any]]:
        """Audio as bytes, events as dicts, until the socket closes; then `close_code` is set."""
        ws = self.ws
        if ws is None:
            return
        try:
            async for raw in ws:
                if isinstance(raw, bytes):
                    yield raw
                    continue
                msg = parse(raw)
                if msg is None:
                    continue
                kind = msg.get("type")
                if kind == "closed":
                    self.close_code = as_int(msg.get("code"))
                    if isinstance(msg.get("usage"), dict):
                        self.final_usage = msg["usage"]
                elif kind == "error":
                    self.errors.append(str(msg.get("code") or "error")[:60])
                yield msg
        except ConnectionClosed:
            pass
        if self.close_code is None:
            self.close_code = ws.close_code

    async def close(self) -> None:
        """Asks the gateway to end the session (it answers `closed` with the final usage), then closes."""
        ws = self.ws
        if ws is None:
            return
        try:
            await ws.send(json.dumps({"type": "close"}))
            await asyncio.wait_for(ws.wait_closed(), 2.0)
        except (ConnectionClosed, TimeoutError, OSError):
            pass
        await self.abort()

    async def abort(self) -> None:
        if self.ws is not None:
            try:
                await self.ws.close()
            except Exception:  # noqa: BLE001
                pass


class LiveAhead(LiveClient):
    """A session opened while the phone rings: what the model says is kept until `release`, then read like any other's."""

    def __init__(self, url: str, token: str) -> None:
        super().__init__(url, token)
        self.audio_ms: int | None = None  # how long it took from connecting to its first audio
        self._kept: asyncio.Queue[bytes | dict[str, Any] | None] = asyncio.Queue()  # None: the session is over
        self._released = asyncio.Event()
        self._spoke = asyncio.Event()  # its first audio is here, or the session is over
        self._reading: asyncio.Task[None] | None = None
        self._staying: asyncio.Task[None] | None = None

    async def connect(self, start: dict[str, Any]) -> LiveReady:
        t0 = time.monotonic()
        ready = await super().connect(start)
        self._reading = asyncio.ensure_future(self._read(t0))
        self._staying = asyncio.ensure_future(self._stay())
        return ready

    async def _read(self, t0: float) -> None:
        try:
            async for m in super().messages():
                if isinstance(m, bytes):
                    if self.audio_ms is None:
                        self.audio_ms = round((time.monotonic() - t0) * 1000)
                        self._spoke.set()
                elif m.get("type") == "usage" and isinstance(m.get("usage"), dict):
                    self.final_usage = m["usage"]  # a running total: what there is if the session is lost
                self._kept.put_nowait(m)
        finally:
            self._kept.put_nowait(None)
            self._spoke.set()

    async def _stay(self) -> None:
        for _ in range(STAY_TIMES):
            try:
                await asyncio.wait_for(self._released.wait(), STAY_S)
                return
            except TimeoutError:
                pass
            try:
                await self.send({"type": "audio_end"})
            except ConnectionClosed:
                return

    def release(self) -> None:
        self._released.set()

    async def messages(self) -> AsyncIterator[bytes | dict[str, Any]]:
        await self._released.wait()
        while (m := await self._kept.get()) is not None:
            yield m
            await asyncio.sleep(0)  # what was kept comes in one burst: let its first words out

    async def silent(self, limit_s: float) -> bool:
        """True when the session is open and the model has said nothing within `limit_s`."""
        try:
            await asyncio.wait_for(self._spoke.wait(), limit_s)
        except TimeoutError:
            return True
        return False

    async def closed(self) -> None:
        """Returns once the session is over."""
        if self._reading is not None:
            await asyncio.wait({self._reading})

    async def close(self) -> None:
        self.release()
        await super().close()
        if self._reading is not None:
            await asyncio.wait({self._reading}, timeout=0.5)  # it takes the final usage


def refused(status: int, body: bytes) -> LiveRefused:
    msg = parse(body.decode("utf-8", "replace")) or {}
    code = msg.get("code") if isinstance(msg.get("code"), str) else STATUS_CODES.get(status, f"http_{status}")
    return LiveRefused(code, status, str(msg.get("error") or "")[:200])


def parse(raw: str) -> dict[str, Any] | None:
    try:
        msg = json.loads(raw)
    except ValueError:
        return None
    return msg if isinstance(msg, dict) else None


def as_int(v: Any) -> int | None:
    return v if isinstance(v, int) and not isinstance(v, bool) else None
