import asyncio
import json
import time
from dataclasses import replace
from typing import Any
from urllib.parse import urlencode

import httpx
import pytest
from conftest import FakeController, FakeTransport, twilio_settings

from voice_service.app import create_app
from voice_service.auth import bearer, callback_token, verify_service_token
from voice_service.calls import CallStatus
from voice_service.config import Settings
from voice_service.controller import ControllerClient
from voice_service.provider_config import VoiceConfig, merge
from voice_service.service import INBOUND_SORRY, CallService
from voice_service.transports.twilio import signature
from voice_service.voicemail import Verdict

CALLER, OURS = "+919876543210", "+15550001111"
FORM = {"CallSid": "CA-1", "From": CALLER, "To": OURS, "Direction": "inbound"}


class InboundController(FakeController):
    def __init__(self, answer: dict[str, Any] | None = None, **kw: Any) -> None:
        super().__init__(**kw)
        self.answer = answer if answer is not None else {"action": "connect", "callId": "in-1"}
        self.asked: list[tuple[str, str, str, str]] = []

    async def inbound(self, provider: str, provider_call_id: str, from_: str, to: str, **_: Any) -> dict[str, Any]:
        self.asked.append((provider, provider_call_id, from_, to))
        return self.answer


class StaticConfig:
    def __init__(self, cfg: VoiceConfig) -> None:
        self.cfg = cfg

    async def get(self) -> VoiceConfig:
        return self.cfg


class FakeSocket:
    async def close(self, code: int = 1000) -> None:
        return None


def build(settings: Settings, controller: InboundController, transport: FakeTransport | None = None) -> tuple[CallService, httpx.AsyncClient, list[VoiceConfig]]:
    built: list[VoiceConfig] = []
    t = transport or FakeTransport(name="twilio")

    def factory(cfg: VoiceConfig, _http: Any) -> FakeTransport:
        built.append(cfg)
        return t

    svc = CallService(settings, controller, StaticConfig(merge(None, settings)), http=httpx.AsyncClient(), transport_factory=factory)  # type: ignore[arg-type]
    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=create_app(settings, svc, manage=False)), base_url="http://voice.test")
    return svc, client, built


def signed(s: Settings, params: dict[str, str], token: str = "tw-token") -> dict[str, Any]:
    url = f"{s.public_base_url}/telephony/twilio/incoming"
    headers = {"content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature(token, url, params)}
    return {"content": urlencode(params), "headers": headers}


async def test_twilio_incoming_streams_a_call_a_workflow_took(settings: Settings) -> None:
    # Exotel stays the provider for placing calls; the Twilio test number's call still gets a Twilio transport.
    s = replace(twilio_settings(settings), telephony_provider="exotel")
    ctl = InboundController()
    svc, client, built = build(s, ctl)
    r = await client.post("/telephony/twilio/incoming", **signed(s, FORM))
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/xml")
    token = callback_token(s.service_secret, "in-1")
    assert f'<Stream url="{s.ws_base_url}/ws/twilio/in-1/{token}">' in r.text
    assert ctl.asked == [("twilio", "CA-1", CALLER, OURS)]
    call = svc.registry.get("in-1")
    assert call is not None and call.inbound and call.answered and call.provider_call_id == "CA-1"
    assert built[0].provider == "twilio"
    assert ctl.types("in-1") == ["answered"]


async def test_a_retried_webhook_gets_the_same_call(settings: Settings) -> None:
    s = twilio_settings(settings)
    ctl = InboundController()
    svc, client, _ = build(s, ctl)
    a = await client.post("/telephony/twilio/incoming", **signed(s, FORM))
    b = await client.post("/telephony/twilio/incoming", **signed(s, FORM))
    assert a.text == b.text and len(ctl.asked) == 1 and svc.registry.active_count() == 1


async def test_twilio_incoming_says_the_controllers_line_when_no_workflow_takes_it(settings: Settings) -> None:
    s = twilio_settings(settings)
    ctl = InboundController({"action": "reject", "reason": "no_workflow", "say": "We'll call you back <soon>.", "callId": "in-9"})
    svc, client, _ = build(s, ctl)
    r = await client.post("/telephony/twilio/incoming", **signed(s, FORM))
    assert r.status_code == 200
    assert "<Say>We'll call you back &lt;soon&gt;.</Say><Hangup/>" in r.text
    assert svc.registry.active_count() == 0 and ctl.events == []


async def test_twilio_incoming_says_an_indian_languages_line_in_english(settings: Settings) -> None:
    s = twilio_settings(settings)
    _, client, _ = build(s, InboundController({"action": "reject", "reason": "no_workflow", "say": "அப்புறமா call பண்றோம்.", "language": "ta"}))
    r = await client.post("/telephony/twilio/incoming", **signed(s, FORM))
    assert f"<Say>{INBOUND_SORRY}</Say>" in r.text  # its voice reads English only


async def test_a_taken_call_is_in_the_callers_language(settings: Settings) -> None:
    svc, _, _ = build(settings, InboundController({"action": "connect", "callId": "in-1", "language": "ta"}))
    answer = await svc.accept_inbound("exotel", "EX-1", CALLER, OURS)
    assert answer.call is not None and answer.call.language == "ta"  # the apology's, should its session not come


async def test_an_unreachable_controller_still_gets_a_polite_line(settings: Settings) -> None:
    s = twilio_settings(settings)
    _, client, _ = build(s, InboundController({"action": "reject", "reason": "controller_unreachable"}))
    r = await client.post("/telephony/twilio/incoming", **signed(s, FORM))
    assert r.status_code == 200 and f"<Say>{INBOUND_SORRY}</Say>" in r.text


async def test_twilio_incoming_refuses_an_unsigned_request(settings: Settings) -> None:
    s = twilio_settings(settings)
    ctl = InboundController()
    _, client, _ = build(s, ctl)
    r = await client.post("/telephony/twilio/incoming", **signed(s, FORM, token="wrong"))
    assert r.status_code == 401
    # No Twilio auth token configured: nothing can be checked, so nothing is let in.
    _, bare, _ = build(settings, ctl)
    r2 = await bare.post("/telephony/twilio/incoming", **signed(settings, FORM))
    assert r2.status_code == 401 and ctl.asked == []


async def test_twilio_incoming_needs_the_call_and_the_caller(settings: Settings) -> None:
    s = twilio_settings(settings)
    ctl = InboundController()
    _, client, _ = build(s, ctl)
    r = await client.post("/telephony/twilio/incoming", **signed(s, {"To": OURS}))
    assert r.status_code == 400 and ctl.asked == []


async def test_at_capacity_it_does_not_ask_the_controller(settings: Settings) -> None:
    s = replace(twilio_settings(settings), max_concurrent_calls=1)
    ctl = InboundController()
    svc, _, _ = build(s, ctl)
    svc.registry.reserve("busy-1", "+919000000001", OURS, "en", "exotel")
    answer = await svc.accept_inbound("twilio", "CA-1", CALLER, OURS)
    assert answer.call is None and answer.say == INBOUND_SORRY and ctl.asked == []


async def test_an_inbound_stream_has_no_voicemail_window_and_ends_when_it_closes(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    from voice_service import pipeline as pl

    ctl = InboundController()
    svc, _, _ = build(twilio_settings(settings), ctl)
    answer = await svc.accept_inbound("twilio", "CA-1", CALLER, OURS)
    assert answer.call is not None
    seen: dict[str, Any] = {}

    async def fake_pipeline(_ws: Any, prt: Any, _serializer: Any) -> None:
        seen["verdict"] = prt.voicemail.verdict

    monkeypatch.setattr(pl, "run_pipeline", fake_pipeline)
    await svc.run_stream(FakeSocket(), answer.call, "MZ-1")
    assert seen["verdict"] == Verdict.HUMAN
    assert answer.call.provider_status == CallStatus.COMPLETED
    assert ctl.types("in-1") == ["answered", "ended"]
    assert ctl.events[-1][2]["terminal"] is True and svc.registry.active_count() == 0


@pytest.mark.parametrize("placing", [False, True])
async def test_a_stream_is_kept_waiting_only_while_a_call_is_being_placed(settings: Settings, placing: bool) -> None:
    svc, _, _ = build(settings, InboundController())
    svc.registry.bind_provider_id(svc.registry.reserve("call-1", CALLER, OURS, "en", "exotel")[0], "EX-1")
    if placing:
        svc.registry.reserve("call-2", CALLER, OURS, "en", "exotel")
    began = time.monotonic()
    assert await svc.locate_stream("EX-9", wait_s=0.3) == (None, None)
    assert (time.monotonic() - began >= 0.3) is placing


async def test_a_stream_that_opens_before_its_placement_is_back_is_found(settings: Settings) -> None:
    svc, _, _ = build(settings, InboundController())
    call, _ = svc.registry.reserve("call-1", CALLER, OURS, "en", "exotel")
    waiting = asyncio.ensure_future(svc.locate_stream("EX-1"))
    await asyncio.sleep(0.05)
    svc.registry.bind_provider_id(call, "EX-1")
    assert await asyncio.wait_for(waiting, 2) == (call, None)


@pytest.mark.parametrize(
    "answer",
    [{"action": "connect", "callId": "in-1"}, {"action": "reject", "reason": "no_workflow", "say": "Call you back.", "language": "ta"}],
)
def test_an_exotel_stream_for_no_placed_call_is_an_incoming_one(settings: Settings, monkeypatch: pytest.MonkeyPatch, answer: dict[str, Any]) -> None:
    import pipecat.runner.utils as pu
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    from voice_service import pipeline as pl

    ctl = InboundController(answer)
    svc, _, _ = build(settings, ctl, FakeTransport())
    ran: list[tuple[str, str]] = []
    said: list[tuple[str, str | None]] = []

    async def parse(_ws: Any) -> tuple[str, dict[str, Any]]:
        return "exotel", {"call_id": "EX-1", "stream_id": "S-1", "from": CALLER, "to": "+911400000000"}

    async def no_call(_pid: str, _call_id: str | None = None, wait_s: float = 3.0) -> tuple[None, None]:
        return None, None

    async def run_stream(ws: Any, call: Any, stream_id: str, _opened_at: float | None = None) -> None:
        ran.append((call.call_id, stream_id))
        await ws.close()

    async def apology(_ws: Any, _serializer: Any, _cfg: Any, _s: Any, language: str, text: str | None = None) -> None:
        said.append((language, text))

    monkeypatch.setattr(pu, "parse_telephony_websocket", parse)
    monkeypatch.setattr(svc, "locate_stream", no_call)
    monkeypatch.setattr(svc, "run_stream", run_stream)
    monkeypatch.setattr(pl, "run_apology_only", apology)
    with TestClient(create_app(settings, svc, manage=False)) as tc:
        with tc.websocket_connect("/ws/exotel") as ws:
            with pytest.raises(WebSocketDisconnect):
                ws.receive_text()
    assert ctl.asked == [("exotel", "EX-1", CALLER, "+911400000000")]
    if answer["action"] == "connect":
        call = svc.registry.get("in-1")
        assert ran == [("in-1", "S-1")] and said == [] and call is not None and call.inbound
    else:
        assert ran == [] and said == [("ta", "Call you back.")]


def client_with(handler: Any) -> tuple[ControllerClient, list[httpx.Request]]:
    seen: list[httpx.Request] = []

    def wrap(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return handler(req)

    return ControllerClient("http://ctl.test/", "secret", httpx.AsyncClient(transport=httpx.MockTransport(wrap))), seen


async def test_the_client_asks_with_a_token_bound_to_no_call() -> None:
    c, seen = client_with(lambda r: httpx.Response(200, json={"action": "connect", "callId": "in-1"}))
    assert await c.inbound("twilio", "CA-1", CALLER, OURS) == {"action": "connect", "callId": "in-1"}
    assert seen[0].method == "POST" and seen[0].url == "http://ctl.test/api/internal/outreach/calls/inbound"
    claims = verify_service_token(bearer(seen[0].headers["authorization"]), "secret")
    assert claims is not None and claims["service"] == "voice" and "callId" not in claims
    assert json.loads(seen[0].content) == {"provider": "twilio", "providerCallId": "CA-1", "from": CALLER, "to": OURS}


def _boom(_r: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("down")


@pytest.mark.parametrize(
    ("handler", "reason"),
    [
        (lambda r: httpx.Response(500, json={"error": "x"}), "controller_500"),
        (lambda r: httpx.Response(401, json={"error": "Unauthorized"}), "controller_401"),
        (lambda r: httpx.Response(200, json={"nope": 1}), "controller_200"),
        (lambda r: httpx.Response(200, content=b"not json"), "controller_200"),
        (_boom, "controller_unreachable"),
    ],
)
async def test_a_failed_routing_reads_as_a_reject(handler: Any, reason: str) -> None:
    c, _ = client_with(handler)
    assert await c.inbound("exotel", "EX-1", CALLER, OURS) == {"action": "reject", "reason": reason}
