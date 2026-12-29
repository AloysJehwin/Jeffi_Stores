"""Client for the controller's internal Outreach endpoints (plan §8)."""

from __future__ import annotations

import asyncio
import time
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

import httpx
from pydantic import BaseModel, ConfigDict, Field

from .auth import outbound_token
from .log import get_logger

log = get_logger("voice.controller")

EVENT_TYPES = ("ringing", "answered", "no_answer", "busy", "voicemail", "transcript", "activity", "ended", "error")
TERMINAL_EVENTS = ("no_answer", "busy", "voicemail", "ended", "error")
TERMINAL_RETRY_S = 120.0
TERMINAL_RETRY_MAX_DELAY_S = 30.0


class Persona(BaseModel):
    model_config = ConfigDict(extra="allow")
    name: str = ""
    voiceId: str = ""


class Session(BaseModel):
    """GET /api/internal/outreach/calls/{callId}/session. Unknown fields are kept (testNumbers, fillers, ...)."""

    model_config = ConfigDict(extra="allow")
    language: str = "en"
    persona: Persona = Field(default_factory=Persona)
    systemPrompt: str
    greeting: str
    tools: list[dict[str, Any]] = Field(default_factory=list)
    maxDurationS: int = 600
    silenceS: float = 14

    def extra(self, key: str, default: Any = None) -> Any:
        return (self.model_extra or {}).get(key, default)


class ToolResult(BaseModel):
    model_config = ConfigDict(extra="allow")
    ok: bool = False
    say: str | None = None
    end: bool = False
    redialLanguage: str | None = None
    data: dict[str, Any] | None = None
    error: str | None = None


class ControllerError(Exception):
    pass


def iso_now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class ControllerClient:
    def __init__(self, base_url: str, secret: str, http: httpx.AsyncClient | None = None, session_timeout_s: float = 5.0) -> None:
        self._base = base_url.rstrip("/")
        self._secret = secret
        self._session_timeout_s = session_timeout_s
        self._http = http or httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=3.0))
        self._bg: set[asyncio.Task[Any]] = set()

    def _url(self, call_id: str, *rest: str) -> str:
        tail = "/".join(quote(p, safe="") for p in rest)
        return f"{self._base}/api/internal/outreach/calls/{quote(call_id, safe='')}/{tail}"

    def _headers(self, call_id: str) -> dict[str, str]:
        return {"authorization": f"Bearer {outbound_token(self._secret, call_id)}", "content-type": "application/json"}

    async def get_session(self, call_id: str, timeout_s: float | None = None) -> Session:
        r = await self._http.get(self._url(call_id, "session"), headers=self._headers(call_id), timeout=timeout_s or self._session_timeout_s)
        if r.status_code != 200:
            raise ControllerError(f"session {r.status_code}")
        return Session.model_validate(r.json())

    async def inbound(self, provider: str, provider_call_id: str, from_: str, to: str, timeout_s: float = 10.0) -> dict[str, Any]:
        """POST /api/internal/outreach/calls/inbound, with a token bound to no call. {action: connect, callId, language}
        once a workflow took the call, else {action: reject, reason, say, language}; a failure reads as a reject with no
        line."""
        try:
            r = await self._http.post(
                f"{self._base}/api/internal/outreach/calls/inbound",
                headers={"authorization": f"Bearer {outbound_token(self._secret)}", "content-type": "application/json"},
                json={"provider": provider, "providerCallId": provider_call_id, "from": from_, "to": to},
                timeout=timeout_s,
            )
        except httpx.HTTPError as e:
            log.warning("inbound routing failed", error=type(e).__name__)
            return {"action": "reject", "reason": "controller_unreachable"}
        try:
            body = r.json() if r.status_code == 200 else None
        except ValueError:
            body = None
        if not isinstance(body, dict) or body.get("action") not in ("connect", "reject"):
            log.warning("inbound routing refused", status=r.status_code)
            return {"action": "reject", "reason": f"controller_{r.status_code}"}
        return body

    async def call_tool(
        self,
        call_id: str,
        tool: str,
        args: dict[str, Any],
        timeout_s: float = 20.0,
        background: bool = False,
        tool_call_id: str | None = None,
        heard: str | None = None,
    ) -> ToolResult:
        # background: the controller answers "started" at once and posts the result to /calls/{id}/inject later.
        # heard: the caller's latest words, which the transcript batches may not have brought it yet.
        body: dict[str, Any] = {"args": args}
        if background:
            body["background"] = True
            if tool_call_id:
                body["toolCallId"] = tool_call_id
        if heard is not None:
            body["heard"] = heard
        r = await self._http.post(self._url(call_id, "tools", tool), headers=self._headers(call_id), json=body, timeout=timeout_s)
        if r.status_code >= 500:
            raise ControllerError(f"tool {tool} {r.status_code}")
        try:
            body = r.json()
        except ValueError as e:
            raise ControllerError(f"tool {tool} {r.status_code}: not json") from e
        if r.status_code != 200:
            # A 4xx still carries an LLM-directed reply when the controller has one; never treat it as success.
            res = ToolResult.model_validate(body) if isinstance(body, dict) else ToolResult()
            res.ok = False
            return res
        return ToolResult.model_validate(body)

    async def post_event(
        self,
        call_id: str,
        type_: str,
        data: dict[str, Any] | None = None,
        at: str | None = None,
        attempts: int = 3,
        backoff_s: float = 0.5,
        retry_for_s: float = TERMINAL_RETRY_S,
        retry_base_s: float = 2.0,
    ) -> bool:
        """Posts an event. A terminal one that is not delivered is kept trying in the background (backoff, `retry_for_s`
        in all) so a controller restart does not leave the call open; the others keep the short retry."""
        if type_ not in EVENT_TYPES:
            raise ValueError(f"unknown event type {type_}")
        body = {"type": type_, "at": at or iso_now(), "data": data or {}}
        terminal = type_ in TERMINAL_EVENTS
        ok, last, final = await self._try_post(call_id, body, attempts, backoff_s)
        if ok:
            return True
        if terminal and not final:
            task = asyncio.ensure_future(self._retry_terminal(call_id, type_, body, last, retry_for_s, retry_base_s))
            self._bg.add(task)
            task.add_done_callback(self._bg.discard)
            return False
        log.warning("event not delivered", callId=call_id, type=type_, reason=last)
        return False

    async def _try_post(self, call_id: str, body: dict[str, Any], attempts: int, backoff_s: float) -> tuple[bool, str, bool]:
        """(delivered, last failure, the controller refused it for good)."""
        last = ""
        for i in range(attempts):
            try:
                r = await self._http.post(self._url(call_id, "events"), headers=self._headers(call_id), json=body, timeout=5.0)
                if r.status_code < 300:
                    return True, "", False
                last = str(r.status_code)
                if 400 <= r.status_code < 500 and r.status_code not in (408, 429):
                    return False, last, True
            except httpx.HTTPError as e:
                last = type(e).__name__
            if i + 1 < attempts:
                await asyncio.sleep(backoff_s * (2**i))
        return False, last, False

    async def _retry_terminal(self, call_id: str, type_: str, body: dict[str, Any], last: str, retry_for_s: float, base_s: float) -> None:
        deadline = time.monotonic() + retry_for_s
        delay = base_s
        while time.monotonic() < deadline:
            await asyncio.sleep(min(delay, TERMINAL_RETRY_MAX_DELAY_S, max(0.0, deadline - time.monotonic())))
            ok, last, final = await self._try_post(call_id, body, 1, 0)
            if ok:
                log.info("terminal event delivered late", callId=call_id, type=type_)
                return
            if final:
                break
            delay *= 2
        log.warning("event not delivered", callId=call_id, type=type_, reason=last)

    async def aclose(self) -> None:
        # A terminal event still being retried gets a moment to land before the client closes.
        if self._bg:
            _, pending = await asyncio.wait(list(self._bg), timeout=5.0)
            for t in pending:
                t.cancel()
        await self._http.aclose()


class TranscriptBuffer:
    """Collects turns; flushes `transcript` events in batches. The full list goes out with the terminal event."""

    def __init__(self, batch_size: int = 6, max_age_s: float = 10.0) -> None:
        self.turns: list[dict[str, Any]] = []
        self._pending: list[dict[str, Any]] = []
        self._batch = batch_size
        self._max_age = max_age_s
        self._first_pending_at: float | None = None

    def add(self, role: str, text: str, now: float | None = None, interrupted: bool = False, fixed: bool = False) -> None:
        text = text.strip()
        if not text:
            return
        t = now if now is not None else time.time()
        turn = {"role": role, "text": text, "at": datetime.fromtimestamp(t, UTC).isoformat(timespec="milliseconds")}
        if interrupted:
            turn["interrupted"] = True
        if fixed:
            turn["fixed"] = True
        self.turns.append(turn)
        self._pending.append(turn)
        if self._first_pending_at is None:
            self._first_pending_at = t

    def said(self, role: str) -> str:
        """All of one side's words so far."""
        return " ".join(" ".join(t["text"] for t in self.turns if t["role"] == role).split())

    def due(self, now: float | None = None) -> bool:
        if not self._pending:
            return False
        t = now if now is not None else time.time()
        first = self._first_pending_at if self._first_pending_at is not None else t
        return len(self._pending) >= self._batch or t - first >= self._max_age

    def take(self) -> list[dict[str, Any]]:
        out, self._pending, self._first_pending_at = self._pending, [], None
        return out
