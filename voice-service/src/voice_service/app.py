"""HTTP + WebSocket surface.

controller -> here (service token):  POST /calls, POST /calls/{callId}/hangup,
                                     POST /calls/{callId}/inject (a background tool's result: {tool, text, toolCallId};
                                     or a change they asked for that moved on: {change: {event, changeId, ..}})
provider -> here (per-call token):   POST /telephony/{provider}/status/{callId}?t=..
provider -> here (signed):           POST /telephony/twilio/incoming   (the number's Voice webhook: someone calls us)
media streams:                       WS /ws/exotel?k=..   (Exotel Voicebot applet; a stream for no call we placed is
                                     an incoming one)
                                     WS /ws/twilio/{callId}/{token}   (Twilio <Connect><Stream>, test calls only)
health:                              GET /healthz (liveness), GET /readyz (503 until the models are preloaded,
                                     and while draining)

SIGTERM (DrainingServer, VOICE_DRAIN_S or SHUTDOWN_GRACE_MS): no new calls, the live ones run on, then uvicorn stops.

More than one replica (routing.py): a callback, hangup, stream or duplicate POST /calls for a call another pod placed
is forwarded to that pod, and a full pod hands a new call to a peer with a free slot. A draining pod advertises 0 slots.
"""

from __future__ import annotations

import asyncio
import json
import os
import signal
import time
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from types import FrameType
from typing import Any
from urllib.parse import parse_qsl

import uvicorn
import httpx
from fastapi import FastAPI, Request, WebSocket
from fastapi.responses import JSONResponse, Response

from .auth import bearer, check_callback_token, verify_service_token
from .config import Settings, bootstrap_env, load_settings
from .controller import ControllerClient
from .log import get_logger, setup_logging
from .provider_config import ProviderConfigSource
from .routing import FORWARDED, MAX_HOPS, RedisDirectory, hops, pod_addr
from .service import INBOUND_SORRY, CallService, Elsewhere, ServiceError
from .transports.twilio import say_twiml, twiml, valid_signature
from .work import parse as parse_change

log = get_logger("voice.app")


def _unauthorized() -> JSONResponse:
    return JSONResponse({"error": "unauthorized"}, status_code=401)


class DrainingServer(uvicorn.Server):
    """uvicorn, except that the first SIGTERM/SIGINT drains (`drain`, up to `drain_s`) before uvicorn stops listening
    and drops every socket (close 1012); a second signal stops at once. `drain_s` 0 = plain uvicorn."""

    def __init__(self, config: uvicorn.Config, drain: Callable[[float], Awaitable[bool]], drain_s: float) -> None:
        super().__init__(config)
        self.drain, self.drain_s = drain, drain_s
        self._loop: asyncio.AbstractEventLoop | None = None
        self._draining = False
        self._drain_task: asyncio.Future[None] | None = None

    async def serve(self, sockets: Any = None) -> None:
        self._loop = asyncio.get_running_loop()
        await super().serve(sockets)

    def handle_exit(self, sig: int, frame: FrameType | None) -> None:
        if self._draining or self.drain_s <= 0 or self._loop is None or self.should_exit:
            super().handle_exit(sig, frame)
            return
        self._draining = True
        self._loop.call_soon_threadsafe(self._start_drain, sig, frame)

    def _start_drain(self, sig: int, frame: FrameType | None) -> None:
        self._drain_task = asyncio.ensure_future(self._drain_then_exit(sig, frame))

    async def _drain_then_exit(self, sig: int, frame: FrameType | None) -> None:
        try:
            await self.drain(self.drain_s)
        except Exception:  # noqa: BLE001
            log.exception("drain failed")
        super().handle_exit(sig, frame)


class _Handshake:
    """The provider socket as pipecat's handshake parser sees it, keeping what it read so a forwarder can replay it."""

    def __init__(self, websocket: WebSocket) -> None:
        self.websocket = websocket
        self.seen: list[str] = []

    async def iter_text(self):  # type: ignore[no-untyped-def]
        async for m in self.websocket.iter_text():
            self.seen.append(m)
            yield m


def build_service(settings: Settings) -> CallService:
    from .recording import s3_uploader

    uploader = s3_uploader(settings.aws_region) if settings.s3_bucket else None
    controller = ControllerClient(settings.controller_url, settings.service_secret, session_timeout_s=settings.session_timeout_s)
    directory = RedisDirectory.from_url(settings.redis_url, pod_addr(settings.pod_ip)) if settings.routed else None
    return CallService(settings, controller, ProviderConfigSource(settings), uploader=uploader, directory=directory)


def create_app(
    settings: Settings | None = None,
    service: CallService | None = None,
    manage: bool = True,
    preload: Callable[[], None] | None = None,
) -> FastAPI:
    """`preload` runs in a thread at startup and /readyz answers 503 until it has finished; by default it is the
    pipeline's model warm-up when `manage` is set, and nothing (ready at once) otherwise."""
    if settings is None:
        bootstrap_env()
        settings = load_settings()
    svc = service or build_service(settings)
    if preload is None and manage:
        from .pipeline import warmup as preload

    async def run_preload(fn: Callable[[], None]) -> None:
        try:
            await asyncio.to_thread(fn)
        except Exception:  # noqa: BLE001
            log.exception("preload failed: staying not ready")
            return
        if not svc.draining:
            app.state.ready = svc.ready = True

    @asynccontextmanager
    async def lifespan(_app: FastAPI):  # type: ignore[no-untyped-def]
        task = asyncio.ensure_future(run_preload(preload)) if preload is not None else None
        if manage:
            await svc.start()
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
            if manage:
                await svc.stop()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.service = svc
    app.state.ready = svc.ready = preload is None

    async def drain(timeout_s: float, poll_s: float = 0.5) -> bool:
        """Stops taking calls, then waits for the live ones to end. True when they all did within `timeout_s`;
        the lifespan's stop() then ends whatever is left."""
        app.state.ready = False
        await svc.begin_drain()
        end = time.monotonic() + timeout_s
        while (calls := svc.registry.active_count()) > 0:
            if time.monotonic() >= end:
                log.warning("drain timed out", activeCalls=calls)
                return False
            await asyncio.sleep(poll_s)
        log.info("drained")
        return True

    app.state.drain = drain

    def authed(request: Request) -> bool:
        return verify_service_token(bearer(request.headers.get("authorization")), settings.service_secret) is not None

    def can_forward(headers: Any) -> bool:
        return hops(headers.get(FORWARDED)) < MAX_HOPS

    async def forward(request: Request, addr: str, body: bytes) -> Response | None:
        """The owning pod's answer to this request, or None when it can't be reached. It checks the auth again."""
        query = f"?{request.url.query}" if request.url.query else ""
        headers = {k: v for k in ("authorization", "content-type", "x-twilio-signature") if (v := request.headers.get(k))}
        headers[FORWARDED] = str(hops(request.headers.get(FORWARDED)) + 1)
        try:
            r = await svc.http.post(f"http://{addr}{request.url.path}{query}", content=body, headers=headers, timeout=25.0)
        except httpx.HTTPError as e:
            log.warning("not forwarded: pod unreachable", pod=addr, path=request.url.path, error=type(e).__name__)
            return None
        return Response(r.content, status_code=r.status_code, media_type=r.headers.get("content-type"))

    @app.get("/healthz")
    async def healthz() -> dict[str, Any]:
        return {
            "ok": True,
            "ready": app.state.ready,
            "draining": svc.draining,
            "routed": svc.directory.enabled,
            "activeCalls": svc.registry.active_count(),
            "maxConcurrentCalls": settings.max_concurrent_calls,
        }

    @app.get("/readyz")
    async def readyz() -> Response:
        body = {"ready": app.state.ready, **({"draining": True} if svc.draining else {})}
        return JSONResponse(body, status_code=200 if app.state.ready else 503)

    @app.post("/calls")
    async def place_call(request: Request) -> Response:
        if not authed(request):
            return _unauthorized()
        try:
            body = await request.json()
        except ValueError:
            return JSONResponse({"error": "invalid json"}, status_code=400)
        if not isinstance(body, dict):
            return JSONResponse({"error": "invalid body"}, status_code=400)
        fwd = can_forward(request.headers)
        try:
            out = await svc.place(
                str(body.get("callId") or ""),
                str(body.get("to") or ""),
                str(body.get("from") or ""),
                str(body.get("language") or "en"),
                spill=fwd,
            )
        except Elsewhere as e:
            # Another pod placed this callId (a duplicate), or this pod is full and that one has a slot.
            res = await forward(request, e.addr, await request.body()) if fwd else None
            if res is not None:
                return res
            if e.spill:
                return JSONResponse({"error": f"{settings.max_concurrent_calls} calls in progress"}, status_code=429)
            return JSONResponse({"error": "this callId is placed by another pod, which can't be reached"}, status_code=502)
        except ServiceError as e:
            return JSONResponse({"error": str(e), **e.detail}, status_code=e.status)
        return JSONResponse(out, status_code=200)

    @app.post("/calls/{call_id}/hangup")
    async def hangup(call_id: str, request: Request) -> Response:
        if not authed(request):
            return _unauthorized()
        if svc.registry.get(call_id) is None and can_forward(request.headers):
            owner = await svc.elsewhere(call_id=call_id)
            res = await forward(request, owner, await request.body()) if owner else None
            if res is not None:
                return res
        out = await svc.hangup(call_id)
        return JSONResponse(out, status_code=200 if out.get("ok") else 404)

    @app.post("/calls/{call_id}/inject")
    async def inject(call_id: str, request: Request) -> Response:
        if not authed(request):
            return _unauthorized()
        raw = await request.body()
        if svc.registry.get(call_id) is None and can_forward(request.headers):
            owner = await svc.elsewhere(call_id=call_id)
            res = await forward(request, owner, raw) if owner else None
            if res is not None:
                return res
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            body = None
        if isinstance(body, dict) and "change" in body:
            change = parse_change(body["change"])
            if change is None:
                return JSONResponse({"ok": False, "reason": "bad change"}, status_code=400)
            ok = svc.inject_change(call_id, change)
            return JSONResponse({"ok": ok}, status_code=200 if ok else 404)
        text = body.get("text") if isinstance(body, dict) else None
        tool = body.get("tool") if isinstance(body, dict) else None
        if not isinstance(text, str) or not text.strip():
            return JSONResponse({"ok": False, "reason": "no text"}, status_code=400)
        # 404: the call is not live here, so the controller keeps the result on the run only.
        ok = svc.inject(call_id, tool if isinstance(tool, str) else "tool", text.strip())
        return JSONResponse({"ok": ok}, status_code=200 if ok else 404)

    @app.post("/telephony/{provider}/status/{call_id}")
    async def status_callback(provider: str, call_id: str, request: Request) -> Response:
        if not check_callback_token(settings.service_secret, call_id, request.query_params.get("t")):
            return _unauthorized()
        raw = await request.body()
        if svc.registry.get(call_id) is None and can_forward(request.headers):
            owner = await svc.elsewhere(call_id=call_id)
            res = await forward(request, owner, raw) if owner else None
            if res is not None:
                return res
        ctype = request.headers.get("content-type", "")
        payload: dict[str, Any]
        if "json" in ctype:
            try:
                parsed = json.loads(raw or b"{}")
            except ValueError:
                return JSONResponse({"error": "invalid json"}, status_code=400)
            payload = parsed if isinstance(parsed, dict) else {}
        else:
            payload = dict(parse_qsl(raw.decode(errors="replace"), keep_blank_values=True))
        if provider == "twilio":
            rt = svc.runtimes.get(call_id)
            token = rt.cfg.twilio_auth_token if rt else ""
            sig = request.headers.get("x-twilio-signature")
            # Signed over the public URL Twilio called (TLS ends at the edge, so request.url is the inner one).
            query = f"?{request.url.query}" if request.url.query else ""
            public_url = f"{settings.public_base_url}{request.url.path}{query}"
            if token and not valid_signature(token, public_url, payload, sig):
                log.warning("twilio signature mismatch", callId=call_id)
                return _unauthorized()
        await svc.on_status(call_id, payload)
        return Response(status_code=204)

    @app.post("/telephony/twilio/incoming")
    async def twilio_incoming(request: Request) -> Response:
        # Signed like the status callback, with the account's auth token; no token configured fails closed.
        raw = await request.body()
        payload = dict(parse_qsl(raw.decode(errors="replace"), keep_blank_values=True))
        cfg = await svc.provider_config.get()
        query = f"?{request.url.query}" if request.url.query else ""
        public_url = f"{settings.public_base_url}{request.url.path}{query}"
        if not valid_signature(cfg.twilio_auth_token, public_url, payload, request.headers.get("x-twilio-signature")):
            log.warning("twilio incoming: signature mismatch")
            return _unauthorized()
        sid, caller = payload.get("CallSid") or "", payload.get("From") or ""
        if not sid or not caller:
            return JSONResponse({"error": "CallSid and From are required"}, status_code=400)
        answer = await svc.accept_inbound("twilio", sid, caller, payload.get("To") or "")
        sorry = answer.say if answer.language == "en" else INBOUND_SORRY  # <Say> is an English voice
        body = twiml(answer.stream_url, answer.call.call_id) if answer.call else say_twiml(sorry)
        return Response(body, media_type="text/xml")

    @app.websocket("/ws/exotel")
    async def exotel_stream(websocket: WebSocket) -> None:
        if settings.ws_key and websocket.query_params.get("k") != settings.ws_key:
            await websocket.close(code=1008)
            return
        await _stream(websocket, expect_call_id=None)

    @app.websocket("/ws/twilio/{call_id}/{token}")
    async def twilio_stream(websocket: WebSocket, call_id: str, token: str) -> None:
        if not check_callback_token(settings.service_secret, call_id, token):
            await websocket.close(code=1008)
            return
        await _stream(websocket, expect_call_id=call_id)

    async def _stream(websocket: WebSocket, expect_call_id: str | None) -> None:
        from pipecat.runner.utils import parse_telephony_websocket

        await websocket.accept()
        opened = time.monotonic()
        handshake = _Handshake(websocket)
        try:
            _kind, data = await parse_telephony_websocket(handshake)
        except Exception:  # noqa: BLE001
            await websocket.close(code=1003)
            return
        provider_call_id = str(data.get("call_id") or "")
        stream_id = str(data.get("stream_id") or "")
        call, owner = await svc.locate_stream(provider_call_id, expect_call_id) if provider_call_id else (None, None)
        if call is None and owner and can_forward(websocket.headers):
            await _forward_stream(websocket, owner, handshake.seen)
            return
        if call is None and owner is None and expect_call_id is None and provider_call_id:
            # Exotel: a stream for no call we placed is someone calling one of our numbers.
            answer = await svc.accept_inbound("exotel", provider_call_id, str(data.get("from") or ""), str(data.get("to") or ""))
            if answer.call is None:
                await svc.refuse_inbound_stream(websocket, "exotel", stream_id, provider_call_id, answer.say, answer.language)
                return
            call = answer.call
        if call is None or (expect_call_id and call.call_id != expect_call_id):
            log.warning("stream for an unknown call refused", callId=expect_call_id)
            await websocket.close(code=1008)
            return
        await svc.run_stream(websocket, call, stream_id, opened)

    async def _forward_stream(websocket: WebSocket, addr: str, handshake: list[str]) -> None:
        """Pipes the provider's media socket to the pod that owns the call, replaying the handshake already read.
        Whichever side closes first closes the other (the owner closing is how an Exotel call hangs up)."""
        from websockets.asyncio.client import connect

        query = f"?{websocket.url.query}" if websocket.url.query else ""
        try:
            upstream = await connect(
                f"ws://{addr}{websocket.url.path}{query}",
                additional_headers={FORWARDED: str(hops(websocket.headers.get(FORWARDED)) + 1)},
                open_timeout=5,
                compression=None,
            )
        except Exception as e:  # noqa: BLE001
            log.warning("stream not forwarded: pod unreachable", pod=addr, error=type(e).__name__)
            await websocket.close(code=1011)
            return
        log.info("stream forwarded to the pod that placed the call", pod=addr)

        async def provider_to_owner() -> None:
            while True:
                msg = await websocket.receive()
                if msg["type"] == "websocket.disconnect":
                    return
                if msg.get("text") is not None:
                    await upstream.send(msg["text"])
                elif msg.get("bytes") is not None:
                    await upstream.send(msg["bytes"])

        async def owner_to_provider() -> None:
            async for m in upstream:
                if isinstance(m, str):
                    await websocket.send_text(m)
                else:
                    await websocket.send_bytes(m)

        async with upstream:
            for m in handshake:
                await upstream.send(m)
            tasks = [asyncio.ensure_future(provider_to_owner()), asyncio.ensure_future(owner_to_provider())]
            try:
                await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            finally:
                for t in tasks:
                    t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
        code = upstream.close_code
        try:
            await websocket.close(code=1000 if code in (None, 1005, 1006) else code)
        except Exception:  # noqa: BLE001
            pass  # the provider already hung up

    return app


def main() -> None:
    bootstrap_env()
    settings = load_settings()
    setup_logging(settings.log_level)
    app = create_app(settings)
    port = int(os.environ.get("PORT") or 8080)
    config = uvicorn.Config(app, host="0.0.0.0", port=port, log_config=None, access_log=False, ws_ping_interval=20)
    # uvicorn re-raises the signal once it has stopped; ignored, so a drained process exits 0.
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    DrainingServer(config, app.state.drain, settings.drain_s).run()


if __name__ == "__main__":
    main()
