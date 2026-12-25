"""More than one replica: calls are routed to the pod that placed them (routing.py, app.py forwarders).

Two real servers on localhost share a fake Redis, so the HTTP and WebSocket forwarders run over real sockets.
"""

import asyncio
import json
import socket
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field, replace
from typing import Any

import httpx
import pytest
import uvicorn
from conftest import FakeController, FakeTransport
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

from voice_service.app import build_service, create_app
from voice_service.auth import callback_token, sign_service_token
from voice_service.config import Settings
from voice_service.provider_config import merge
from voice_service.routing import FORWARDED, POD_FORGET_S, Directory, RedisDirectory, hops, pod_addr
from voice_service.service import CallService, InboundAnswer


class FakeRedis:
    """The few redis.asyncio calls RedisDirectory makes (TTLs ignored)."""

    def __init__(self) -> None:
        self.kv: dict[str, str] = {}
        self.hashes: dict[str, dict[str, str]] = {}
        self.down = False

    def _up(self) -> None:
        if self.down:
            raise ConnectionError("redis down")

    async def set(self, name: str, value: str, ex: int | None = None, nx: bool = False) -> bool | None:
        self._up()
        if nx and name in self.kv:
            return None
        self.kv[name] = value
        return True

    async def get(self, name: str) -> str | None:
        self._up()
        return self.kv.get(name)

    async def delete(self, *names: str) -> int:
        self._up()
        return sum(1 for n in names if self.kv.pop(n, None) is not None)

    async def hset(self, name: str, key: str, value: str) -> int:
        self._up()
        self.hashes.setdefault(name, {})[key] = value
        return 1

    async def hgetall(self, name: str) -> dict[str, str]:
        self._up()
        return dict(self.hashes.get(name, {}))

    async def hdel(self, name: str, *keys: str) -> int:
        self._up()
        h = self.hashes.get(name, {})
        return sum(1 for k in keys if h.pop(k, None) is not None)


class StaticConfig:
    def __init__(self, settings: Settings) -> None:
        self.cfg = merge(None, settings)

    async def get(self) -> Any:
        return self.cfg


@dataclass
class Pod:
    addr: str
    svc: CallService
    ctl: FakeController
    transport: FakeTransport
    settings: Settings
    served: list[tuple[str, str]] = field(default_factory=list)

    @property
    def url(self) -> str:
        return f"http://{self.addr}"


def auth(s: Settings) -> dict[str, str]:
    tok = sign_service_token({"service": "controller", "tenantId": "00000000-0000-0000-0000-000000000000"}, s.service_secret)
    return {"authorization": f"Bearer {tok}"}


BODY = {"callId": "call-1", "to": "+919876543210", "from": "+911400000000", "language": "hi"}


def echo_stream(pod: Pod):  # type: ignore[no-untyped-def]
    """Stands in for the pipeline: says who served the stream, echoes one message, hangs up."""

    async def run_stream(websocket: Any, call: Any, stream_id: str, _opened_at: float | None = None) -> None:
        pod.served.append((call.call_id, stream_id))
        await websocket.send_text(json.dumps({"servedBy": pod.addr, "callId": call.call_id}))
        msg = await websocket.receive_text()
        await websocket.send_text(f"echo:{msg}")
        await websocket.close()

    return run_stream


@asynccontextmanager
async def cluster(settings: Settings, tmp_path: Any, n: int = 2, **overrides: Any) -> AsyncIterator[tuple[list[Pod], FakeRedis]]:
    redis = FakeRedis()
    pods: list[Pod] = []
    running: list[tuple[uvicorn.Server, asyncio.Future[Any]]] = []
    try:
        for i in range(n):
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.bind(("127.0.0.1", 0))
            addr = f"127.0.0.1:{sock.getsockname()[1]}"
            s = replace(settings, state_dir=str(tmp_path / f"pod{i}"), ws_key="wk", **overrides)
            t, ctl = FakeTransport(), FakeController()
            svc = CallService(
                s,
                ctl,  # type: ignore[arg-type]
                StaticConfig(s),  # type: ignore[arg-type]
                http=httpx.AsyncClient(),
                transport_factory=lambda _c, _h, t=t: t,
                directory=RedisDirectory(redis, addr),
            )
            pod = Pod(addr, svc, ctl, t, s)
            svc.run_stream = echo_stream(pod)  # type: ignore[method-assign]
            server = uvicorn.Server(
                uvicorn.Config(create_app(s, svc, manage=False), log_config=None, access_log=False, lifespan="off",
                               timeout_graceful_shutdown=2)
            )
            running.append((server, asyncio.ensure_future(server.serve(sockets=[sock]))))
            while not server.started:
                await asyncio.sleep(0.01)
            pods.append(pod)
        yield pods, redis
    finally:
        for server, task in running:
            server.should_exit = True
        await asyncio.gather(*(task for _, task in running), return_exceptions=True)
        for p in pods:
            await p.svc.http.aclose()


async def place(pod: Pod, body: dict[str, Any] = BODY) -> httpx.Response:
    async with httpx.AsyncClient() as c:
        return await c.post(f"{pod.url}/calls", json=body, headers=auth(pod.settings))


TWILIO_HANDSHAKE = [
    {"event": "connected", "protocol": "Call", "version": "1.0.0"},
    {"event": "start", "sequenceNumber": "1", "streamSid": "MZ1",
     "start": {"streamSid": "MZ1", "callSid": "PCID-call-1", "accountSid": "AC1", "customParameters": {"callId": "call-1"}}},
]
EXOTEL_HANDSHAKE = [
    {"event": "connected"},
    {"event": "start", "sequence_number": 1, "stream_sid": "S1",
     "start": {"stream_sid": "S1", "call_sid": "PCID-call-1", "account_sid": "exo-sid", "from": "+919876543210", "to": "+911400000000"}},
]


@pytest.mark.parametrize("provider", ["exotel", "twilio"])
async def test_a_stream_at_the_non_owning_pod_is_served_by_the_owner(settings: Settings, tmp_path: Any, provider: str) -> None:
    async with cluster(settings, tmp_path) as ([a, b], _):
        assert (await place(a)).json() == {"providerCallId": "PCID-call-1"}
        if provider == "exotel":
            path, handshake = "/ws/exotel?k=wk", EXOTEL_HANDSHAKE
        else:
            path, handshake = f"/ws/twilio/call-1/{callback_token(settings.service_secret, 'call-1')}", TWILIO_HANDSHAKE
        async with connect(f"ws://{b.addr}{path}") as ws:  # Traefik picked pod B
            for m in handshake:
                await ws.send(json.dumps(m))
            hello = json.loads(await asyncio.wait_for(ws.recv(), 5))
            await ws.send('{"event":"media"}')
            assert await asyncio.wait_for(ws.recv(), 5) == 'echo:{"event":"media"}'
            with pytest.raises(ConnectionClosed):
                await asyncio.wait_for(ws.recv(), 5)
            assert ws.close_code == 1000  # the owner hung up: the provider's socket closes too
        assert hello == {"servedBy": a.addr, "callId": "call-1"}
        assert a.served == [("call-1", "MZ1" if provider == "twilio" else "S1")] and b.served == []


async def test_a_provider_hangup_reaches_the_owner(settings: Settings, tmp_path: Any) -> None:
    async with cluster(settings, tmp_path) as ([a, b], _):
        ended = asyncio.Event()

        async def run_stream(websocket: Any, call: Any, stream_id: str, _opened_at: float | None = None) -> None:
            from starlette.websockets import WebSocketDisconnect

            await websocket.send_text("hi")
            try:
                await websocket.receive_text()
            except WebSocketDisconnect:
                ended.set()

        a.svc.run_stream = run_stream  # type: ignore[method-assign]
        await place(a)
        async with connect(f"ws://{b.addr}/ws/exotel?k=wk") as ws:
            for m in EXOTEL_HANDSHAKE:
                await ws.send(json.dumps(m))
            assert await asyncio.wait_for(ws.recv(), 5) == "hi"
        await asyncio.wait_for(ended.wait(), 5)


async def test_an_unknown_stream_is_still_refused(settings: Settings, tmp_path: Any) -> None:
    async with cluster(settings, tmp_path) as ([_, b], _r):
        # Unknown to every pod, so it is treated as an incoming call that no workflow takes.
        async def no_workflow(*_a: Any, **_k: Any) -> InboundAnswer:
            return InboundAnswer(None)

        async def refuse(websocket: Any, *_a: Any) -> None:
            await websocket.close(code=1008)

        b.svc.accept_inbound, b.svc.refuse_inbound_stream = no_workflow, refuse  # type: ignore[method-assign]
        async with connect(f"ws://{b.addr}/ws/exotel?k=wk") as ws:
            for m in EXOTEL_HANDSHAKE:
                await ws.send(json.dumps(m))
            with pytest.raises(ConnectionClosed):
                await asyncio.wait_for(ws.recv(), 6)
            assert ws.close_code == 1008


async def test_callbacks_hangup_and_duplicates_reach_the_owner(settings: Settings, tmp_path: Any) -> None:
    async with cluster(settings, tmp_path) as ([a, b], _):
        await place(a)
        tok = callback_token(settings.service_secret, "call-1")
        async with httpx.AsyncClient() as c:
            r = await c.post(f"{b.url}/telephony/exotel/status/call-1?t={tok}",
                             json={"CallSid": "PCID-call-1", "EventType": "answered", "Status": "in-progress"})
            assert r.status_code == 204
            bad = await c.post(f"{b.url}/telephony/exotel/status/call-1?t=wrong", json={"CallSid": "PCID-call-1"})
            assert bad.status_code == 401
            dup = await c.post(f"{b.url}/calls", json=BODY, headers=auth(b.settings))
            assert dup.status_code == 200 and dup.json() == {"providerCallId": "PCID-call-1", "duplicate": True}
            h = await c.post(f"{b.url}/calls/call-1/hangup", headers=auth(b.settings))
            assert h.status_code == 200 and h.json() == {"ok": True}
            assert (await c.post(f"{b.url}/calls/call-1/hangup")).status_code == 401
        await asyncio.sleep(0.05)
        assert a.ctl.types("call-1") == ["ringing", "answered"] and b.ctl.events == []
        assert a.svc.registry.get("call-1").hangup_requested  # type: ignore[union-attr]
        assert len(a.transport.placed) == 1 and b.transport.placed == [] and b.svc.registry.get("call-1") is None


async def test_a_forwarded_request_is_not_forwarded_again(settings: Settings, tmp_path: Any) -> None:
    async with cluster(settings, tmp_path) as ([a, b], _):
        await place(a)
        tok = callback_token(settings.service_secret, "call-1")
        async with httpx.AsyncClient() as c:
            r = await c.post(f"{b.url}/telephony/exotel/status/call-1?t={tok}", headers={FORWARDED: "2"},
                             json={"CallSid": "PCID-call-1", "EventType": "answered", "Status": "in-progress"})
        assert r.status_code == 204
        await asyncio.sleep(0.05)
        assert a.ctl.types("call-1") == ["ringing"]


async def test_a_full_pod_hands_the_call_to_a_peer_with_a_slot(settings: Settings, tmp_path: Any) -> None:
    async with cluster(settings, tmp_path, max_concurrent_calls=1) as ([a, b], _):
        await place(a)
        assert (await place(a, {**BODY, "callId": "call-2"})).status_code == 429  # no peer has advertised yet
        await b.svc.advertise(force=True)
        r = await place(a, {**BODY, "callId": "call-2"})
        assert r.status_code == 200 and r.json() == {"providerCallId": "PCID-call-2"}
        assert [p.call_id for p in a.transport.placed] == ["call-1"] and [p.call_id for p in b.transport.placed] == ["call-2"]
        # Its callbacks reach B wherever they land.
        tok = callback_token(settings.service_secret, "call-2")
        async with httpx.AsyncClient() as c:
            await c.post(f"{a.url}/telephony/exotel/status/call-2?t={tok}",
                         json={"CallSid": "PCID-call-2", "EventType": "terminal", "Status": "busy"})
        await asyncio.sleep(0.05)
        assert b.ctl.types("call-2") == ["ringing", "busy"]
        await a.svc.advertise(force=True)
        await b.svc.advertise(force=True)
        assert (await place(b, {**BODY, "callId": "call-3"})).status_code == 200  # B is free again; A is full
        assert (await place(a, {**BODY, "callId": "call-4"})).status_code == 429  # both full: B refuses the spilled call


async def test_a_pod_still_warming_up_takes_no_spilled_calls(settings: Settings, tmp_path: Any) -> None:
    async with cluster(settings, tmp_path, max_concurrent_calls=1) as ([a, b], _):
        await place(a)
        b.svc.ready = False
        await b.svc.advertise(force=True)
        assert (await place(a, {**BODY, "callId": "call-2"})).status_code == 429 and b.transport.placed == []


# ── Redis outages ──


def asgi(svc: CallService, s: Settings) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(s, svc, manage=False)), base_url="http://voice.test")


def routed_service(settings: Settings, redis: FakeRedis) -> tuple[CallService, FakeTransport]:
    t = FakeTransport()
    svc = CallService(settings, FakeController(), StaticConfig(settings), http=httpx.AsyncClient(),  # type: ignore[arg-type]
                      transport_factory=lambda _c, _h: t, directory=RedisDirectory(redis, "10.0.0.1:8080"))
    return svc, t


async def test_redis_down_on_a_pod_that_has_seen_no_peers_places_as_one_replica(settings: Settings) -> None:
    redis = FakeRedis()
    redis.down = True
    svc, t = routed_service(settings, redis)
    r = await asgi(svc, settings).post("/calls", json=BODY, headers=auth(settings))
    assert r.status_code == 200 and len(t.placed) == 1


async def test_redis_down_with_peers_refuses_the_call(settings: Settings) -> None:
    redis = FakeRedis()
    svc, t = routed_service(settings, redis)
    await redis.hset("voice-route:pods", "10.0.0.2:8080", json.dumps({"active": 0, "max": 4, "at": svc.directory.clock()}))
    await svc.advertise(force=True)
    assert svc.directory.alone is False
    redis.down = True
    r = await asgi(svc, settings).post("/calls", json=BODY, headers=auth(settings))
    assert r.status_code == 503 and t.placed == [] and svc.registry.active_count() == 0


# ── the directory ──


async def test_claims_are_exclusive_and_released_only_by_their_owner() -> None:
    redis = FakeRedis()
    a, b = RedisDirectory(redis, "10.0.0.1:8080"), RedisDirectory(redis, "10.0.0.2:8080")
    assert await a.claim("c1") is None
    assert await b.claim("c1") == "10.0.0.1:8080"
    assert await a.claim("c1") is None  # its own claim again
    await b.release("c1")
    assert await b.owner(call_id="c1") == "10.0.0.1:8080"
    await a.bind("c1", "P1")
    assert await b.owner(provider_call_id="P1") == "10.0.0.1:8080"
    await a.release("c1")
    assert await b.owner(call_id="c1") is None
    redis.down = True
    assert await b.owner(call_id="c1", provider_call_id="P1") is None  # a failed lookup is "not known"


async def test_spare_peer_picks_the_freest_live_peer() -> None:
    redis = FakeRedis()
    now = [1000.0]
    me = RedisDirectory(redis, "10.0.0.1:8080", clock=lambda: now[0])
    rows = {
        "10.0.0.1:8080": {"active": 0, "max": 4, "at": 1000.0},  # itself
        "10.0.0.2:8080": {"active": 3, "max": 4, "at": 999.0},
        "10.0.0.3:8080": {"active": 1, "max": 4, "at": 998.0},
        "10.0.0.4:8080": {"active": 0, "max": 4, "at": 900.0},  # stale
        "10.0.0.5:8080": {"active": 0, "max": 0, "at": 999.0},  # warming up
        "10.0.0.6:8080": {"active": 0, "max": 4, "at": 1000.0 - POD_FORGET_S - 1},  # gone
    }
    for addr, info in rows.items():
        await redis.hset("voice-route:pods", addr, json.dumps(info))
    assert await me.spare_peer() == "10.0.0.3:8080"
    assert "10.0.0.6:8080" not in redis.hashes["voice-route:pods"]
    await me.leave()
    assert "10.0.0.1:8080" not in redis.hashes["voice-route:pods"]


def test_helpers_and_wiring(settings: Settings) -> None:
    assert pod_addr("10.42.0.7") == "10.42.0.7:8080" and pod_addr("fd00::7") == "[fd00::7]:8080" and pod_addr("") == ""
    assert hops(None) == 0 and hops("1") == 1 and hops("x") == 2
    single = build_service(settings)
    assert type(single.directory) is Directory and not single.directory.enabled
    routed = build_service(replace(settings, redis_url="redis://:pw@redis:6379", pod_ip="10.42.0.7"))
    assert isinstance(routed.directory, RedisDirectory) and routed.directory.addr == "10.42.0.7:8080"
