import asyncio
import signal

import httpx
import pytest
import uvicorn
from conftest import FakeController, FakeTransport
from test_app import BODY, StaticConfig, auth

from voice_service.app import DrainingServer, create_app
from voice_service.auth import callback_token
from voice_service.config import Settings, load_settings
from voice_service.provider_config import merge
from voice_service.service import CallService


def make(settings: Settings):  # type: ignore[no-untyped-def]
    svc = CallService(
        settings,
        FakeController(),  # type: ignore[arg-type]
        StaticConfig(merge(None, settings)),  # type: ignore[arg-type]
        http=httpx.AsyncClient(),
        transport_factory=lambda _cfg, _http: FakeTransport(),
    )
    app = create_app(settings, svc, manage=False)
    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://voice.test")
    return app, client


async def test_drain_takes_no_new_calls_and_waits_for_the_live_one(settings: Settings) -> None:
    app, client = make(settings)
    assert (await client.post("/calls", json=BODY, headers=auth(settings))).status_code == 200
    draining = asyncio.ensure_future(app.state.drain(5, 0.01))
    await asyncio.sleep(0.03)
    assert not draining.done()
    assert (await client.get("/healthz")).json()["draining"] is True
    ready = await client.get("/readyz")
    assert ready.status_code == 503 and ready.json() == {"ready": False, "draining": True}
    new = await client.post("/calls", json={**BODY, "callId": "call-2"}, headers=auth(settings))
    assert new.status_code == 503
    repeat = await client.post("/calls", json=BODY, headers=auth(settings))
    assert repeat.status_code == 200 and repeat.json()["duplicate"] is True
    token = callback_token(settings.service_secret, "call-1")
    await client.post(f"/telephony/exotel/status/call-1?t={token}",
                      json={"CallSid": "PCID-call-1", "EventType": "terminal", "Status": "busy"})
    assert await asyncio.wait_for(draining, 2) is True


async def test_drain_gives_up_after_its_timeout(settings: Settings) -> None:
    app, client = make(settings)
    await client.post("/calls", json=BODY, headers=auth(settings))
    assert await app.state.drain(0.05, 0.01) is False


async def test_first_signal_drains_before_uvicorn_stops() -> None:
    seen: list[float] = []
    release = asyncio.Event()

    async def drain(timeout_s: float) -> bool:
        seen.append(timeout_s)
        await release.wait()
        return True

    server = DrainingServer(uvicorn.Config(lambda *_: None), drain, 7)
    server._loop = asyncio.get_running_loop()
    server.handle_exit(signal.SIGTERM, None)
    await asyncio.sleep(0.02)
    assert seen == [7] and server.should_exit is False
    release.set()
    await asyncio.sleep(0.02)
    assert server.should_exit is True


async def test_zero_drain_is_plain_uvicorn() -> None:
    async def drain(_timeout_s: float) -> bool:
        raise AssertionError("not called")

    server = DrainingServer(uvicorn.Config(lambda *_: None), drain, 0)
    server._loop = asyncio.get_running_loop()
    server.handle_exit(signal.SIGTERM, None)
    assert server.should_exit is True


@pytest.mark.parametrize(("env", "expected"), [
    ({}, 20.0),
    ({"SHUTDOWN_GRACE_MS": "45000"}, 45.0),
    ({"SHUTDOWN_GRACE_MS": "45000", "VOICE_DRAIN_S": "900"}, 900.0),
    ({"VOICE_DRAIN_S": "0"}, 0.0),
    ({"VOICE_DRAIN_S": "-5"}, 0.0),
])
def test_drain_seconds(env: dict[str, str], expected: float) -> None:
    assert load_settings(env).drain_s == expected
