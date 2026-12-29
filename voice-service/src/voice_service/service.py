"""Call orchestration: placing calls, provider status callbacks, media sockets, watchdogs and the terminal event."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any
from urllib.parse import quote

import httpx

from . import greeting
from .auth import callback_token
from .calls import CapacityError, Call, CallRegistry, CallStatus, Outcome, StatusUpdate, end_detail, terminal_event, usage_report
from .config import Settings, normalize_number
from .controller import ControllerClient, Session
from .greeting import Greeting
from .log import get_logger, mask_phone
from .provider_config import ProviderConfigSource, VoiceConfig
from .routing import ADVERTISE_EVERY_S, Directory
from .transports import PlaceRequest, Transport, TransportError, build_transport
from .transports.twilio import allowed_test_number
from .work import Change

log = get_logger("voice.service")


class ServiceError(Exception):
    status = 500

    def __init__(self, message: str, **detail: Any) -> None:
        super().__init__(message)
        self.detail = detail


class NotConfigured(ServiceError):
    status = 503


class Forbidden(ServiceError):
    status = 403


class AtCapacity(ServiceError):
    status = 429


class PlacementFailed(ServiceError):
    status = 502


class BadRequest(ServiceError):
    status = 400


class Draining(ServiceError):
    status = 503


class RoutingUnavailable(ServiceError):
    status = 503


class Elsewhere(Exception):
    """The call, or (`spill`) a free slot, is on another pod (`addr`): the app forwards the request there."""

    def __init__(self, addr: str, spill: bool = False) -> None:
        super().__init__(addr)
        self.addr = addr
        self.spill = spill


@dataclass
class Runtime:
    """Per-call objects the registry's plain Call doesn't hold."""

    transport: Transport
    cfg: VoiceConfig
    placed: asyncio.Event = field(default_factory=asyncio.Event)
    session_task: asyncio.Task[Session] | None = None
    greeting: Greeting = field(default_factory=Greeting)
    pipeline_rt: Any = None  # pipeline.CallRuntime while the media socket is up
    answered: asyncio.Task[None] | None = None  # the `answered` event being posted


# Said when no workflow takes an incoming call and the controller gave no line of its own (unreachable, at capacity), so
# nobody has told us the caller's language.
INBOUND_SORRY = "Thanks for calling. We can't take your call right now. We'll call you back soon."


@dataclass
class InboundAnswer:
    """A call coming in: the reserved call to stream (Twilio: to `stream_url`), or the line to say before hanging up."""

    call: Call | None
    say: str = INBOUND_SORRY
    stream_url: str = ""
    language: str = "en"  # of `say`


TransportFactory = Callable[[VoiceConfig, httpx.AsyncClient], Transport]


class CallService:
    def __init__(
        self,
        settings: Settings,
        controller: ControllerClient,
        provider_config: ProviderConfigSource,
        http: httpx.AsyncClient | None = None,
        transport_factory: TransportFactory = build_transport,
        uploader: Any = None,
        clock: Callable[[], float] = time.time,
        directory: Directory | None = None,
    ) -> None:
        self.settings = settings
        self.controller = controller
        self.provider_config = provider_config
        self.http = http or httpx.AsyncClient()
        self.transport_factory = transport_factory
        self.uploader = uploader
        self.clock = clock
        self.registry = CallRegistry(settings.max_concurrent_calls, settings.state_dir)
        self.runtimes: dict[str, Runtime] = {}
        self.draining = False
        self.directory = directory or Directory()
        self.ready = True  # the app clears this until the models are preloaded; peers don't spill calls to it
        self._adv_active, self._adv_at = -1, 0.0
        self._watchdog: asyncio.Task[None] | None = None
        self._bg: set[asyncio.Task[Any]] = set()

    # ── lifecycle ──

    async def start(self) -> None:
        """Report calls a previous process left in flight as `error` (it can't resume them), then watch calls."""
        for row in self.registry.take_orphans():
            await self.controller.post_event(row["callId"], "error", {"reason": "restart", "terminal": True})
            log.warning("orphaned call reported", callId=row["callId"])
        self._watchdog = asyncio.ensure_future(self._watch())

    async def begin_drain(self) -> None:
        """No new calls from here; the live ones carry on."""
        self.draining = True
        await self.advertise(force=True)  # 0 slots: peers stop handing this pod new calls

    async def stop(self) -> None:
        self.ready = False
        if self._watchdog:
            self._watchdog.cancel()
        for call in self.registry.active():
            rt = self.runtimes.get(call.call_id)
            if rt and rt.pipeline_rt is not None:
                rt.pipeline_rt.request_end("restart", grace_s=0.0)
                rt.pipeline_rt.settle()
            elif rt:
                await rt.greeting.close()
            if rt and call.provider_call_id:
                try:
                    await rt.transport.hangup(call.provider_call_id)
                except Exception:  # noqa: BLE001
                    pass
            call.outcome, call.error_reason = Outcome.ERROR, "restart"
            call.hangup_by, call.end_reason = call.hangup_by or "system", call.end_reason or "restart"
            spent = usage_report(call, call.local_duration_s())
            known = {k: v for k, v in (("usage", spent), ("metrics", call.metrics)) if v}
            await self._emit(call, "error", {"reason": "restart", "transcript": call.transcript, **end_detail(call), **known})
        await self.directory.leave()
        await self.directory.close()

    def _spawn(self, coro: Awaitable[Any]) -> asyncio.Task[Any]:
        t = asyncio.ensure_future(coro)
        self._bg.add(t)
        t.add_done_callback(self._bg.discard)
        return t

    # ── controller -> voice-service ──

    async def place(self, call_id: str, to: str, from_: str, language: str, spill: bool = True) -> dict[str, Any]:
        """Raises Elsewhere when another pod owns this callId, or (with `spill`) when this pod is full and a peer
        has a free slot."""
        if not call_id or not normalize_number(to):
            raise BadRequest("callId and to are required")
        existing = self.registry.get(call_id)
        if existing is not None:
            return await self._existing(existing)
        if self.draining:
            # Never claim here: a peer with a free slot takes it, else 503.
            peer = await self.directory.spare_peer() if spill else None
            if peer:
                raise Elsewhere(peer, spill=True)
            raise Draining("voice-service is shutting down: no new calls")
        missing = self.settings.missing_base()
        if missing:
            raise NotConfigured("voice-service is not configured", missing=missing)
        cfg = await self.provider_config.get()
        missing = cfg.missing()
        if missing:
            raise NotConfigured(
                "no provider config: set it in admin Settings -> Providers (or the env fallback)",
                missing=missing,
                sources=cfg.sources_report(),
            )
        to_n = normalize_number(to)
        if cfg.provider == "twilio":
            allow = set(cfg.test_numbers) | await self._session_test_numbers(call_id)
            if not allowed_test_number(to_n, allow):
                log.warning("twilio refused a non-test number", callId=call_id, to=mask_phone(to_n))
                raise Forbidden("twilio is for test calls only: this number is not on the test allowlist")
        try:
            call, created = self.registry.reserve(call_id, to_n, normalize_number(from_), language or "en", cfg.provider)
        except CapacityError as e:
            peer = await self.directory.spare_peer() if spill else None
            if peer:
                raise Elsewhere(peer, spill=True) from e
            raise AtCapacity(str(e)) from e
        if not created:
            return await self._existing(call)
        rt = Runtime(transport=self.transport_factory(cfg, self.http), cfg=cfg)
        self.runtimes[call_id] = rt
        try:
            owner = await self.directory.claim(call_id)
        except Exception as e:  # noqa: BLE001
            owner = None
            log.warning("call routing unavailable", callId=call_id, error=type(e).__name__, alone=self.directory.alone)
            if not self.directory.alone:
                # Peers exist: a stream landing on one of them couldn't find this call. Ring nobody.
                self._unreserve(call, rt)
                raise RoutingUnavailable("call routing is unavailable") from e
        if owner:
            self._unreserve(call, rt)
            raise Elsewhere(owner)
        token = callback_token(self.settings.service_secret, call_id)
        base = self.settings.public_base_url
        req = PlaceRequest(
            call_id=call_id,
            to=to_n,
            from_=normalize_number(from_),
            ring_timeout_s=self.settings.ring_timeout_s,
            time_limit_s=self.settings.max_call_ceiling_s,
            status_url=f"{base}/telephony/{cfg.provider}/status/{quote(call_id)}?t={token}",
            stream_url=f"{self.settings.ws_base_url}/ws/twilio/{quote(call_id)}/{token}",
        )
        try:
            pid = await rt.transport.place_call(req)
        except TransportError as e:
            self._unreserve(call, rt)
            await self.directory.release(call_id)
            log.warning("placing failed", callId=call_id, provider=cfg.provider, error=str(e))
            why = {"providerStatus": e.status, "providerCode": e.code, "providerReason": e.reason}
            raise PlacementFailed(str(e), **{k: v for k, v in why.items() if v}) from e
        self.registry.bind_provider_id(call, pid)
        await self.directory.bind(call_id, pid)
        rt.placed.set()
        if call.stream_started_at is None and not call.terminal_sent:  # it can be answered, or over, before this
            self._prepare(call, rt)
        log.info("call placed", callId=call_id, provider=cfg.provider, to=mask_phone(to_n))
        if not call.ringing_sent:
            call.ringing_sent = True
            self._spawn(self.controller.post_event(call_id, "ringing", {"provider": cfg.provider, "providerCallId": pid}))
        return {"providerCallId": pid}

    def _prepare(self, call: Call, rt: Runtime) -> None:
        """While it rings: the session, and the greeting made from it, so nothing is held up when they answer. For a call that
        came in, the session and the models alone (greeting.prepare)."""
        rt.session_task = asyncio.ensure_future(self.controller.get_session(call.call_id))
        rt.session_task.add_done_callback(lambda t: t.cancelled() or t.exception())
        rt.greeting = greeting.prepare(call, rt.cfg, self.settings, rt.session_task, self.http)

    def _unreserve(self, call: Call, rt: Runtime) -> None:
        self.registry.release_failed_placement(call)
        self.runtimes.pop(call.call_id, None)
        rt.placed.set()

    async def _existing(self, call: Call) -> dict[str, Any]:
        rt = self.runtimes.get(call.call_id)
        if rt is not None and not rt.placed.is_set():
            try:
                await asyncio.wait_for(rt.placed.wait(), 20)
            except TimeoutError:
                pass
        if call.provider_call_id is None:
            raise PlacementFailed("the first request for this callId failed or is still placing")
        return {"providerCallId": call.provider_call_id, "duplicate": True}

    async def _session_test_numbers(self, call_id: str) -> set[str]:
        session = None
        for attempt in range(2):  # one retry: a slow controller must not turn a test number away
            try:
                session = await self.controller.get_session(call_id)
                break
            except Exception as e:  # noqa: BLE001
                log.warning("session for the test allowlist failed", callId=call_id, attempt=attempt + 1, error=type(e).__name__)
        if session is None:
            return set()
        raw = session.extra("testNumbers") or []
        return {normalize_number(n) for n in raw if isinstance(n, str) and normalize_number(n)}

    async def hangup(self, call_id: str) -> dict[str, Any]:
        call = self.registry.get(call_id)
        if call is None:
            return {"ok": False, "reason": "unknown call"}
        call.hangup_requested = True
        rt = self.runtimes.get(call_id)
        if rt and rt.pipeline_rt is not None:
            rt.pipeline_rt.request_end("hangup", grace_s=0.0)
        elif rt and call.provider_call_id:
            call.hangup_by, call.end_reason = "operator", "operator_hangup"
            await rt.transport.hangup(call.provider_call_id)
        return {"ok": True}

    def inject(self, call_id: str, tool: str, text: str) -> bool:
        """A background tool's result for a live call; False when this pod has no media stream for it."""
        rt = self.runtimes.get(call_id)
        if self.registry.get(call_id) is None or rt is None or rt.pipeline_rt is None or rt.pipeline_rt.end is not None:
            return False
        rt.pipeline_rt.queue_result(tool, text)
        return True

    def inject_change(self, call_id: str, change: Change) -> bool:
        """A change they asked for on a live call moved on (work.py); False when this pod has no media stream for it, or the
        call is ending. It is kept even then: an end can be called off."""
        rt = self.runtimes.get(call_id)
        if self.registry.get(call_id) is None or rt is None or rt.pipeline_rt is None:
            return False
        rt.pipeline_rt.on_change(change)
        return rt.pipeline_rt.end is None

    # ── someone calls us ──

    async def accept_inbound(self, provider: str, provider_call_id: str, from_: str, to: str) -> InboundAnswer:
        """A call to one of our numbers. The controller decides whether a workflow answers it; a yes reserves the call
        as answered (no ringing, no voicemail check) and prepares it, so the media stream then runs it like a placed
        call. A provider's retry of the same call gets the same answer."""
        existing = self.registry.by_provider_id(provider_call_id)
        if existing is not None:
            return self._inbound_answer(existing)
        caller = normalize_number(from_)
        if not caller or self.draining or self.settings.missing_base():
            return InboundAnswer(None)
        if self.registry.active_count() >= self.registry.max_concurrent:
            log.warning("inbound call refused: at capacity", provider=provider, from_=mask_phone(caller))
            return InboundAnswer(None)
        cfg = replace(await self.provider_config.get(), provider=provider)
        decision = await self.controller.inbound(provider, provider_call_id, caller, normalize_number(to))
        call_id = str(decision.get("callId") or "") if decision.get("action") == "connect" else ""
        language = str(decision.get("language") or "en")
        if not call_id:
            say = decision.get("say")
            log.info("inbound call not taken", provider=provider, reason=decision.get("reason"), from_=mask_phone(caller))
            return InboundAnswer(None, say, language=language) if isinstance(say, str) and say.strip() else InboundAnswer(None)
        try:
            call, created = self.registry.reserve(call_id, caller, normalize_number(to), language, provider)
        except Exception as e:  # noqa: BLE001
            # The controller bound the call to a workflow: end it there too, or the run waits out its timeout.
            log.warning("inbound call refused after routing", callId=call_id, error=str(e))
            self._spawn(self.controller.post_event(call_id, "error", {"reason": "at_capacity", "terminal": True}))
            return InboundAnswer(None)
        if created:
            call.inbound = True
            rt = Runtime(transport=self.transport_factory(cfg, self.http), cfg=cfg)
            rt.placed.set()
            self.runtimes[call_id] = rt
            self.registry.bind_provider_id(call, provider_call_id)
            try:  # so a Twilio stream landing on another pod is forwarded here
                await self.directory.claim(call_id)
                await self.directory.bind(call_id, provider_call_id)
            except Exception as e:  # noqa: BLE001
                log.warning("inbound call routing unavailable", callId=call_id, error=type(e).__name__)
            self._prepare(call, rt)
            await self.mark_answered(call, self.clock())
            log.info("inbound call taken", callId=call_id, provider=provider, from_=mask_phone(caller))
        return self._inbound_answer(call)

    def _inbound_answer(self, call: Call) -> InboundAnswer:
        token = callback_token(self.settings.service_secret, call.call_id)
        return InboundAnswer(call, "", f"{self.settings.ws_base_url}/ws/twilio/{quote(call.call_id)}/{token}")

    async def refuse_inbound_stream(
        self, websocket: Any, provider: str, stream_id: str, provider_call_id: str, say: str, language: str = "en"
    ) -> None:
        """An incoming call's media stream no workflow took: say `say` with the language's default voice, then close."""
        from . import pipeline as pl

        try:
            cfg = replace(await self.provider_config.get(), provider=provider)
            serializer = self.transport_factory(cfg, self.http).serializer(stream_id, provider_call_id)
            await pl.run_apology_only(websocket, serializer, cfg, self.settings, language, text=say)
        except Exception:  # noqa: BLE001
            log.exception("inbound refusal failed")
        finally:
            try:
                await websocket.close()
            except Exception:  # noqa: BLE001
                pass

    # ── provider -> voice-service ──

    async def on_status(self, call_id: str, payload: dict[str, Any]) -> None:
        call = self.registry.get(call_id)
        rt = self.runtimes.get(call_id)
        if call is None or rt is None:
            return
        upd = rt.transport.parse_status(payload)
        if upd is None:
            return
        if call.provider_call_id and upd.provider_call_id != call.provider_call_id:
            log.warning("status for another provider call ignored", callId=call_id)
            return
        await self.apply_status(call, upd)

    async def apply_status(self, call: Call, upd: StatusUpdate) -> None:
        now = self.clock()
        log.info("provider status", callId=call.call_id, status=upd.raw_status)
        if upd.status == CallStatus.RINGING and not call.ringing_sent:
            call.ringing_sent = True
            await self.controller.post_event(call.call_id, "ringing", {})
        elif upd.status == CallStatus.ANSWERED:
            await self.mark_answered(call, now)
        elif upd.status is not None and upd.status != CallStatus.RINGING:
            call.provider_raw, call.provider_code, call.provider_reason = upd.raw_status, upd.code, upd.reason
            call.provider_status = upd.status
            call.provider_terminal_at = now
            if upd.duration_s is not None:
                call.provider_duration_s = upd.duration_s
            await self.maybe_finish(call)

    async def mark_answered(self, call: Call, now: float) -> None:
        """Posts `answered` without holding the call up for it; the events after it wait in _post."""
        if call.answered_at is None:
            call.answered_at = now
        rt = self.runtimes.get(call.call_id)
        if rt is not None and rt.answered is None:
            rt.answered = self._spawn(self.controller.post_event(call.call_id, "answered", {}))
            await asyncio.sleep(0)  # on its way before the call's own work starts

    async def _post(self, call: Call, rt: Runtime | None, type_: str, data: dict[str, Any]) -> None:
        """An event of an answered call, never ahead of `answered`."""
        if rt is not None and rt.answered is not None and not rt.answered.done():
            await asyncio.wait({rt.answered})
        await self.controller.post_event(call.call_id, type_, data)

    async def maybe_finish(self, call: Call) -> bool:
        ev = terminal_event(call, self.clock())
        if ev is None:
            return False
        rt = self.runtimes.get(call.call_id)
        if rt is not None and call.stream_started_at is None:
            await rt.greeting.close()  # nobody heard it; what it spent goes with the event
            ev = terminal_event(call, self.clock())
        if ev is not None:  # else it was sent meanwhile
            await self._emit(call, *ev)
        return True

    async def _emit(self, call: Call, type_: str, data: dict[str, Any]) -> None:
        if call.terminal_sent:
            return
        self.registry.mark_terminal(call)
        rt = self.runtimes.pop(call.call_id, None)
        log.info("call finished", callId=call.call_id, event=type_, durationS=data.get("durationS"))
        await self._post(call, rt, type_, {**data, "terminal": True})

    # ── media socket ──

    async def locate_stream(
        self, provider_call_id: str, call_id: str | None = None, wait_s: float = 3.0
    ) -> tuple[Call | None, str | None]:
        """A media stream's call by the provider's call id: (call, None) when it is here, (None, owner) when another
        pod placed it, else (None, None). Waits up to `wait_s` while a call is being placed: a fast answer can open the
        stream before the placement response is back. With none, it is someone calling us, who isn't kept waiting."""
        end = time.monotonic() + wait_s
        while True:
            # Read before the lookup, so a placement that comes back in between is found by it. Another pod's can't be seen.
            placing = not self.directory.alone or any(c.provider_call_id is None for c in self.registry.active())
            call = self.registry.by_provider_id(provider_call_id)
            if call is not None:
                return call, None
            owner = await self.elsewhere(call_id, provider_call_id)
            if owner:
                return None, owner
            if not placing or time.monotonic() >= end:
                return None, None
            await asyncio.sleep(0.1)

    async def elsewhere(self, call_id: str | None = None, provider_call_id: str | None = None) -> str | None:
        """The pod that owns a call this process doesn't hold, when calls are routed between pods."""
        if not self.directory.enabled:
            return None
        owner = await self.directory.owner(call_id, provider_call_id)
        return owner if owner and owner != self.directory.addr else None

    async def run_stream(self, websocket: Any, call: Call, stream_id: str, opened_at: float | None = None) -> None:
        """Runs a call on its media stream. `opened_at` (monotonic): when that opened, if not just now."""
        from . import pipeline as pl
        from .conversation import ProviderWatch, TurnState
        from .talk_metrics import TalkMetrics
        from .voicemail import Verdict, VoicemailDetector

        rt = self.runtimes.get(call.call_id)
        if rt is None or call.stream_started_at is not None or call.terminal_sent:
            await websocket.close()
            return
        now = self.clock()
        call.stream_started_at = now
        await self.mark_answered(call, now)
        serializer = rt.transport.serializer(stream_id, call.provider_call_id or "")
        s = self.settings
        t = time.monotonic()
        opened = t if opened_at is None else opened_at
        picked_up = min(opened, t - (now - call.answered_at))
        rt.greeting.open(opened, s, picked_up)
        try:
            if call.hangup_requested:
                await websocket.close()
                return
            session: Session | None = None
            try:
                task = rt.session_task
                if task is None or (task.done() and (task.cancelled() or task.exception() is not None)):
                    task = asyncio.ensure_future(self.controller.get_session(call.call_id))  # it failed while the phone rang
                session = await asyncio.wait_for(asyncio.shield(task), s.session_timeout_s)
            except Exception as e:  # noqa: BLE001
                log.error("session unavailable", callId=call.call_id, error=type(e).__name__)
            if session is None:
                call.outcome, call.error_reason = Outcome.ERROR, "session_unavailable"
                call.hangup_by, call.end_reason = "system", "session_unavailable"
                await pl.run_apology_only(websocket, serializer, rt.cfg, s, call.language)
                return
            deps = pl.CallDeps(
                controller=self.controller,
                settings=s,
                uploader=self.uploader,
                post_event=lambda type_, data: self._post(call, rt, type_, data),
            )
            prt = pl.CallRuntime(
                call=call,
                session=session,
                cfg=rt.cfg,
                deps=deps,
                turn=TurnState(silence_s=float(session.silenceS or 14), dead_air_s=s.dead_air_s),
                # They rang us: a person is on the line, so no voicemail window.
                voicemail=VoicemailDetector(verdict=Verdict.HUMAN, reason="inbound") if call.inbound else VoicemailDetector(window_s=s.voicemail_window_s),
                watch=ProviderWatch(stt_miss_speech_s=s.stt_miss_speech_s, llm_first_token_s=s.llm_first_token_s),
                talk=TalkMetrics(picked_up_at=picked_up),
                greeting=rt.greeting,
            )
            rt.pipeline_rt = prt
            from .live_engine import run_call

            await run_call(websocket, prt, serializer)  # the pipeline, or Gemini Live when the session asks for it
        except Exception as e:  # noqa: BLE001
            log.exception("pipeline crashed", callId=call.call_id)
            if call.outcome is None:
                call.outcome, call.error_reason = Outcome.ERROR, f"crash:{type(e).__name__}"
        finally:
            rt.pipeline_rt = None
            call.stream_ended_at = self.clock()
            await rt.greeting.close()
            call.pipeline_done = True
            if call.inbound and call.provider_status is None:
                # An incoming call has no status callback: the stream closing is the end of the call.
                call.provider_status, call.provider_terminal_at = CallStatus.COMPLETED, call.stream_ended_at
            if call.provider_call_id and call.outcome in (Outcome.VOICEMAIL, Outcome.ERROR):
                try:
                    await rt.transport.hangup(call.provider_call_id)
                except Exception:  # noqa: BLE001
                    pass
            await self.maybe_finish(call)

    # ── watchdogs ──

    async def _watch(self) -> None:
        while True:
            await asyncio.sleep(1.0)
            try:
                await self.sweep()
            except Exception:  # noqa: BLE001
                log.exception("watchdog sweep failed")

    async def advertise(self, force: bool = False) -> None:
        """This pod's free slots, for peers that are full (every ADVERTISE_EVERY_S, or when the count changes)."""
        if not self.directory.enabled:
            return
        active, now = self.registry.active_count(), time.monotonic()
        if not force and active == self._adv_active and now - self._adv_at < ADVERTISE_EVERY_S:
            return
        self._adv_active, self._adv_at = active, now
        await self.directory.advertise(active, self.settings.max_concurrent_calls if self.ready and not self.draining else 0)

    async def sweep(self) -> None:
        await self.advertise()
        now = self.clock()
        s = self.settings
        for call in self.registry.active():
            rt = self.runtimes.get(call.call_id)
            if await self.maybe_finish(call):
                continue
            if call.provider_call_id is None:
                continue
            if not call.answered and call.provider_status is None and now - call.created_at > s.ring_timeout_s + 20:
                # The provider never reported back: treat as unanswered and make sure it stops ringing.
                if rt:
                    await rt.transport.hangup(call.provider_call_id)
                call.hangup_by, call.end_reason = "system", "no_provider_callback"
                call.provider_status, call.provider_terminal_at = CallStatus.NO_ANSWER, now
                await self.maybe_finish(call)
            elif call.answered_at and not call.stream_started_at and now - call.answered_at > 15:
                # Answered but the media stream never connected: nothing can be said on this call.
                if rt:
                    await rt.transport.hangup(call.provider_call_id)
                call.outcome, call.error_reason = Outcome.ERROR, "stream_not_connected"
                call.hangup_by, call.end_reason = "system", "stream_not_connected"
                call.pipeline_done, call.stream_ended_at = True, now
                await self.maybe_finish(call)
            elif call.stream_started_at and not call.pipeline_done and now - call.stream_started_at > s.max_call_ceiling_s + 60:
                if rt and rt.pipeline_rt is not None:
                    rt.pipeline_rt.request_end("ceiling", grace_s=0.0)
