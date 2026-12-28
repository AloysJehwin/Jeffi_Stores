"""Claude tool calls -> the controller's tool endpoint.

Rules (plan §2, §8):
- `say` from the controller is spoken verbatim and the LLM is not run again for that turn;
- a filler plays if the controller takes longer than `filler_after_s`: the tool's own when it is in the call's language;
- `end` hangs up after the speech, unless the caller goes on talking (pipeline.went_on; the LLM is told so);
  `redialLanguage` ends the call too and is reported in the terminal event so the controller rings back in that language;
- no false success: when the controller fails, the LLM sees ok=false and is told not to claim success;
- a tool that times out may still finish on the controller: the LLM is told it is in progress and must not call it
  again, and that does not count toward the repeated-failure block;
- no loops: a tool that fails the same way again is not spoken twice, and after two such failures the same call
  (same arguments) is not made again; changed arguments go through;
- a background tool (a workflow tool node set to run in the background) answers "started" at once; the controller
  posts its result to /calls/{id}/inject and CallRuntime speaks it in at the next quiet moment;
- a quiet tool (a save, the preview link: `quiet` in the session) never holds the talk. The model has said its next line
  beside the call, so it isn't run again; the request goes on behind the conversation, one after another, and what came
  of it reaches the model as a note only when there is something to know. Any other tool waits for them first.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from . import phrases
from .controller import ToolResult
from .log import get_logger

log = get_logger("voice.tools")

FAILED_RESULT = {
    "ok": False,
    "error": "Sorry, I couldn't do that just now. Let's continue.",
}
REPEAT_NOTE = "It failed the same way as before, so that line was not said again. Do not retry unless something changed."
BLOCKED_RESULT = {
    "ok": False,
    "error": "This failed twice already on this call. Do not call it again; say briefly our team will sort it out, and carry on.",
}
STILL_WORKING_RESULT = {
    "ok": False,
    "error": "still_working",
    "note": "That action is still in progress and may complete on its own. Do not call it again; carry on and tell the caller it is being done.",
}
MAX_SAME_FAILURES = 2
STARTED_RESULT = {
    "ok": True,
    "status": "started",
    "note": "It runs in the background and you will be told when it finishes. Tell the caller briefly it is being done and carry on; do not call it again for the same thing.",
}
ENDS_NOTE = "The call ends now, unless they say something more. Then it goes on: answer them, and end it again when they are done."
BACKGROUND_ACK_S = 5.0
NOTED_RESULT = {
    "ok": True,
    "status": "noted",
    "note": "It is being done while you two talk; a note tells you if something comes of it. Never say it is saved or noted: just carry on.",
}
QUIET_TIMEOUT_S = 30.0  # nobody is waiting for it
QUIET_RETRY_S = 1.0  # a save the controller didn't take is sent once more
CATCH_UP_S = 3.0  # at most, that a tool waits for the quiet ones before it
TURN_LIMIT_RESULT = {
    "ok": False,
    "error": "No more tools this turn. Answer the caller now with what you have.",
}


class _TimedOut:
    """A tool call that outlived its limit; the controller's handler may still finish."""


TIMED_OUT = _TimedOut()


class _Started:
    """The controller took a background tool; its result comes later through /calls/{id}/inject."""


STARTED = _Started()


def _is_timeout(e: BaseException) -> bool:
    return isinstance(e, (httpx.TimeoutException, TimeoutError))


ONLY_BYE = frozenset({"markOutcome"})  # its line is a goodbye and no more; the others' say what was booked, or that we won't call


class ToolBackend(Protocol):
    async def call_tool(
        self, call_id: str, tool: str, args: dict[str, Any], timeout_s: float = ..., background: bool = ..., tool_call_id: str | None = ...,
        heard: str | None = ...,
    ) -> ToolResult: ...


@dataclass
class ToolOutcome:
    result: dict[str, Any]  # the function result the LLM sees
    say: str | None = None
    end: bool = False
    redial_language: str | None = None
    run_llm: bool = True


Speak = Callable[[str, bool], Awaitable[None]]  # (text, append_to_context)
EndCall = Callable[[str | None, bool], Awaitable[None]]  # (redial_language, a say was queued)
Hook = Callable[[], None]


@dataclass
class ToolDispatcher:
    call_id: str
    backend: ToolBackend
    speak: Speak
    end_call: EndCall
    language: str = "en"
    filler_after_s: float = 1.8
    timeout_s: float = 20.0
    filler_override: list[str] | None = None
    filler: Callable[[str], Awaitable[None]] | None = None  # how a filler is spoken (default: speak, not in context)
    meta: dict[str, ToolMeta] = field(default_factory=dict)  # per tool, from a workflow's tool nodes
    max_per_turn: int | None = None  # tool calls the model may chain before the caller speaks again
    on_started: Hook | None = None
    on_finished: Hook | None = None
    on_failed: Callable[[str, str], None] | None = None  # (tool, why) for the call's trace
    on_note: Callable[[str, str, str, str | None], None] | None = None  # (kind, tool, "wait"|"background", detail) for the trace
    on_news: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None  # (tool, what came of it) of a quiet tool
    heard: Callable[[], str] | None = None  # the caller's latest words, sent with each call (the controller checks quotes)
    _fillers_played: int = field(default=0, init=False)
    # tool -> (failure, times in a row, the last failed arguments)
    _failures: dict[str, tuple[str, int, str]] = field(default_factory=dict, init=False)
    _turn_calls: int = field(default=0, init=False)
    _behind: asyncio.Task[None] | None = field(default=None, init=False)  # the last quiet request; each waits for the one before

    def new_turn(self) -> None:
        self._turn_calls = 0

    async def dispatch(
        self, name: str, args: dict[str, Any], tool_call_id: str | None = None, spoke: bool | None = None, said_bye: bool = False
    ) -> ToolOutcome:
        """`spoke`: whether the model said something beside this call. None: nobody can tell, so no tool is a quiet one.
        `said_bye`: that was a goodbye, so the tool's own would be the second."""
        if self.max_per_turn and self._turn_calls >= self.max_per_turn:
            log.info("tool over turn limit", callId=self.call_id, tool=name)
            self._failed(name, "turn_limit")
            return ToolOutcome(result=dict(TURN_LIMIT_RESULT))
        self._turn_calls += 1
        key = _args_key(args)
        last = self._failures.get(name)
        if last and last[1] >= MAX_SAME_FAILURES and last[2] == key:
            log.info("tool blocked", callId=self.call_id, tool=name)
            self._failed(name, "blocked_after_repeated_failures")
            return ToolOutcome(result=dict(BLOCKED_RESULT))
        meta = self.meta.get(name)
        heard = self._heard()  # as the model called it: a quiet request may go out later
        if spoke is not None and meta and meta.quiet and not meta.background:
            self._note("tool_started", name, "background")
            self._behind = asyncio.ensure_future(self._quietly(name, args, key, self._behind, heard))
            return ToolOutcome(result=dict(NOTED_RESULT), run_llm=not spoke)
        if self._behind is not None and not self._behind.done():
            await asyncio.wait({self._behind}, timeout=CATCH_UP_S)
        step = "background" if meta and meta.background else "wait"
        self._note("tool_started", name, step)
        if meta and meta.background:
            res = await self._start(name, args, tool_call_id, heard)
            if res is STARTED:
                self._failures.pop(name, None)
                log.info("tool started in background", callId=self.call_id, tool=name)
                return ToolOutcome(result=dict(STARTED_RESULT), run_llm=True)
        else:
            if self.on_started:
                self.on_started()
            try:
                res = await self._call(name, args, heard)
            finally:
                if self.on_finished:
                    self.on_finished()
        if step == "wait":
            self._note("tool_finished", name, step, "timeout" if isinstance(res, _TimedOut) else "ok" if res and res.ok else "failed")
        if isinstance(res, _TimedOut):
            # Not a failure to count: the action may still happen, so the model must not run it again.
            log.warning("tool timed out", callId=self.call_id, tool=name)
            return ToolOutcome(result=dict(STILL_WORKING_RESULT), run_llm=True)
        outcome = self._unrepeat(name, key, to_outcome(res))
        log.info("tool", callId=self.call_id, tool=name, ok=bool(res and res.ok), end=outcome.end,
                 redial=bool(outcome.redial_language))
        said_bye = said_bye and outcome.end and name in ONLY_BYE
        if outcome.say and not said_bye:
            await self.speak(outcome.say, True)
        if outcome.end or outcome.redial_language:
            await self.end_call(outcome.redial_language, outcome.say is not None or said_bye)
        return outcome

    def _note(self, kind: str, name: str, step: str, detail: str | None = None) -> None:
        if self.on_note:
            self.on_note(kind, name, step, detail)

    def _heard(self) -> dict[str, Any]:
        """`heard` for the controller, when anything was heard."""
        words = self.heard() if self.heard else ""
        return {"heard": words} if words else {}

    async def _quietly(
        self, name: str, args: dict[str, Any], key: str, before: asyncio.Task[None] | None, heard: dict[str, Any]
    ) -> None:
        """A quiet tool's request, after the ones before it. It outlives the call: what they said is still saved."""
        if before is not None:
            await asyncio.wait({before})
        res: ToolResult | None = None
        why = "failed"
        for attempt in (1, 2):
            try:
                res = await self.backend.call_tool(self.call_id, name, args, timeout_s=QUIET_TIMEOUT_S, **heard)
                break
            except Exception as e:  # noqa: BLE001
                log.warning("quiet tool failed", callId=self.call_id, tool=name, attempt=attempt, error=type(e).__name__)
                if _is_timeout(e):
                    why = "timeout"
                    break  # it may still be done
                if attempt == 1:
                    await asyncio.sleep(QUIET_RETRY_S)
        ok = bool(res and res.ok)
        self._note("tool_finished", name, "background", "ok" if ok else why)
        log.info("tool", callId=self.call_id, tool=name, ok=ok, quiet=True)
        if res is None:
            self._failed(name, why)
        outcome = self._unrepeat(name, key, to_outcome(res))
        news = {k: v for k, v in outcome.result.items() if k != "said"}
        if outcome.say:
            news["news"] = outcome.say
        if self.on_news and why != "timeout" and set(news) != {"ok"}:
            await self.on_news(name, news)

    async def _start(
        self, name: str, args: dict[str, Any], tool_call_id: str | None, heard: dict[str, Any]
    ) -> ToolResult | None | _Started:
        """Asks the controller to run the tool in the background: no filler; STARTED when it took it."""
        try:
            res = await self.backend.call_tool(
                self.call_id, name, args, timeout_s=BACKGROUND_ACK_S, background=True, tool_call_id=tool_call_id, **heard
            )
        except Exception as e:  # noqa: BLE001
            log.warning("background tool not started", callId=self.call_id, tool=name, error=type(e).__name__)
            self._failed(name, "timeout" if _is_timeout(e) else type(e).__name__)
            return None
        data = res.data if isinstance(res.data, dict) else {}
        return STARTED if res.ok and data.get("started") is True else res

    def _unrepeat(self, name: str, key: str, outcome: ToolOutcome) -> ToolOutcome:
        """Counts a tool's identical failures in a row; the second one is not spoken again, the LLM answers instead."""
        if outcome.result.get("ok"):
            self._failures.pop(name, None)
            return outcome
        sig = f"{outcome.result.get('error', '')}|{outcome.say or ''}"
        last = self._failures.get(name)
        times = last[1] + 1 if last and last[0] == sig else 1
        self._failures[name] = (sig, times, key)
        if times < 2 or not outcome.say or outcome.end or outcome.redial_language:
            return outcome
        result = {k: v for k, v in outcome.result.items() if k != "said"}
        result["note"] = REPEAT_NOTE
        return ToolOutcome(result=result, run_llm=True)

    async def _call(self, name: str, args: dict[str, Any], heard: dict[str, Any]) -> ToolResult | None | _TimedOut:
        # Shielded: an interruption that cancels this handler must not abort a controller action half-way.
        meta = self.meta.get(name)
        timeout_s = meta.timeout_s if meta and meta.timeout_s else self.timeout_s
        task = asyncio.ensure_future(self.backend.call_tool(self.call_id, name, args, timeout_s=timeout_s, **heard))
        try:
            return await asyncio.wait_for(asyncio.shield(task), self.filler_after_s)
        except TimeoutError:
            # The filler's wait ran out, unless the call itself raised it.
            if task.done() and not task.cancelled() and task.exception() is not None and _is_timeout(task.exception()):
                return self._timed_out(name)
        except Exception as e:  # noqa: BLE001
            if _is_timeout(e):
                return self._timed_out(name)
            log.warning("tool failed", callId=self.call_id, tool=name, error=type(e).__name__)
            self._failed(name, type(e).__name__)
            return None
        own = meta.filler if meta and meta.filler and phrases.fits(meta.filler, self.language) else None
        line = own or phrases.filler(self.language, self._fillers_played, self.filler_override)
        await (self.filler(line) if self.filler else self.speak(line, False))
        self._fillers_played += 1
        try:
            return await asyncio.shield(task)
        except Exception as e:  # noqa: BLE001
            if _is_timeout(e):
                return self._timed_out(name)
            log.warning("tool failed", callId=self.call_id, tool=name, error=type(e).__name__)
            self._failed(name, type(e).__name__)
            return None

    def _timed_out(self, name: str) -> _TimedOut:
        self._failed(name, "timeout")
        return TIMED_OUT

    def _failed(self, name: str, why: str) -> None:
        if self.on_failed:
            self.on_failed(name, why)


def _args_key(args: dict[str, Any]) -> str:
    try:
        return json.dumps(args, sort_keys=True, default=str)
    except (TypeError, ValueError):
        return repr(args)


def to_outcome(res: ToolResult | None) -> ToolOutcome:
    if res is None:
        return ToolOutcome(result=dict(FAILED_RESULT), run_llm=True)
    say = (res.say or "").strip() or None
    result: dict[str, Any] = {"ok": bool(res.ok)}
    if say:
        result["said"] = say
    if isinstance(res.data, dict) and res.data:
        result["data"] = res.data
    error = (res.error or "").strip() if isinstance(res.error, str) else ""
    if error:
        result["error"] = error
    elif not res.ok and not say:
        result["error"] = FAILED_RESULT["error"]
    redial = (res.redialLanguage or "").strip() or None
    ends = bool(res.end) or redial is not None
    if res.end and redial is None:
        result["note"] = ENDS_NOTE
    return ToolOutcome(result=result, say=say, end=bool(res.end), redial_language=redial, run_llm=not say and not ends)


@dataclass(frozen=True)
class ToolMeta:
    timeout_s: float | None = None
    filler: str | None = None
    cancel_on_interrupt: bool | None = None
    background: bool = False
    quiet: bool = False


def tool_meta(tools: list[dict[str, Any]]) -> dict[str, ToolMeta]:
    """Session tools' optional timeoutS / filler / cancelOnInterrupt / background (set on a workflow's tool nodes) and quiet
    (set by the controller on the tools the talk need not wait for), by tool name."""
    out: dict[str, ToolMeta] = {}
    for t in tools:
        if not isinstance(t, dict) or not isinstance(t.get("name"), str):
            continue
        raw = t.get("timeoutS")
        timeout = float(raw) if isinstance(raw, (int, float)) and not isinstance(raw, bool) and 0 < raw <= 120 else None
        filler = t["filler"].strip()[:200] if isinstance(t.get("filler"), str) and t["filler"].strip() else None
        cancel = t["cancelOnInterrupt"] if isinstance(t.get("cancelOnInterrupt"), bool) else None
        background, quiet = t.get("background") is True, t.get("quiet") is True
        if timeout or filler or cancel is not None or background or quiet:
            out[t["name"]] = ToolMeta(timeout_s=timeout, filler=filler, cancel_on_interrupt=cancel, background=background, quiet=quiet)
    return out


def max_tool_calls(raw: Any) -> int | None:
    """The session's maxToolCallsPerTurn (1-10), or None for no cap."""
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or raw < 1:
        return None
    return min(int(raw), 10)


def tool_schemas(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Session tools -> {name, description, properties, required}. Accepts Anthropic (`input_schema`), OpenAI-style
    (`parameters`, or wrapped in `function`) and bare JSON Schema with a `name`/`title`."""
    out = []
    for t in tools:
        if not isinstance(t, dict):
            continue
        fn = t.get("function") if isinstance(t.get("function"), dict) else t
        name = fn.get("name") or fn.get("title")
        if not isinstance(name, str) or not name:
            continue
        schema = fn.get("input_schema") or fn.get("inputSchema") or fn.get("parameters")
        if not isinstance(schema, dict):
            schema = fn if isinstance(fn.get("properties"), dict) else {}
        out.append({
            "name": name,
            "description": str(fn.get("description") or ""),
            "properties": dict(schema.get("properties") or {}),
            "required": [r for r in (schema.get("required") or []) if isinstance(r, str)],
        })
    return out
