"""Which pod owns a call when more than one replica runs (README: Scaling past one pod).

A call lives in the process that placed it. With REDIS_URL and POD_IP set, the owner's address (`<pod ip>:8080`) is
kept in Redis under the callId and the provider's call id, so a media stream, status callback, hangup or duplicate
POST /calls that lands on another pod is forwarded to the owner (app.py). Without them every lookup is local, as with
one replica.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from typing import Any

from .log import get_logger

log = get_logger("voice.routing")

FORWARDED = "x-voice-forwarded"  # hop count on pod-to-pod requests
MAX_HOPS = 2
PREFIX = "voice-route:"
KEY_TTL_S = 7200  # outlives any call (ring + 900 s ceiling) and the registry's 1 h idempotency tail
POD_STALE_S = 15.0
POD_FORGET_S = 300.0
ADVERTISE_EVERY_S = 5.0


def hops(raw: str | None) -> int:
    try:
        return max(0, int(raw or 0))
    except ValueError:
        return MAX_HOPS


def pod_addr(ip: str, port: int = 8080) -> str:
    ip = ip.strip()
    if not ip:
        return ""
    return f"[{ip}]:{port}" if ":" in ip else f"{ip}:{port}"


def _s(v: Any) -> str:
    return v.decode() if isinstance(v, bytes) else str(v or "")


class Directory:
    """One replica: nothing is shared, so no call is ever elsewhere."""

    enabled = False
    addr = ""
    alone = True

    async def claim(self, call_id: str) -> str | None:
        return None

    async def bind(self, call_id: str, provider_call_id: str) -> None:
        return None

    async def release(self, call_id: str) -> None:
        return None

    async def owner(self, call_id: str | None = None, provider_call_id: str | None = None) -> str | None:
        return None

    async def advertise(self, active: int, capacity: int) -> None:
        return None

    async def spare_peer(self) -> str | None:
        return None

    async def leave(self) -> None:
        return None

    async def close(self) -> None:
        return None


class RedisDirectory(Directory):
    """callId and provider call id -> owner address, plus each pod's free slots (for spilling a call to a peer).

    `client` is a redis.asyncio client with decode_responses (or anything with the same get/set/delete/hset/hgetall/
    hdel coroutines). Errors propagate from `claim` (the caller decides); lookups log and answer "not known".
    """

    enabled = True

    def __init__(self, client: Any, addr: str, clock: Callable[[], float] = time.time) -> None:
        self.r = client
        self.addr = addr
        self.clock = clock
        # False once another live pod has been seen: then a Redis outage refuses new calls instead of placing ones
        # whose streams might land on a pod that can't find them.
        self.alone = True

    @classmethod
    def from_url(cls, url: str, addr: str) -> RedisDirectory:
        import redis.asyncio as redis

        return cls(redis.Redis.from_url(url, decode_responses=True, socket_timeout=2, socket_connect_timeout=2), addr)

    def _call(self, call_id: str) -> str:
        return f"{PREFIX}call:{call_id}"

    def _pcid(self, provider_call_id: str) -> str:
        return f"{PREFIX}pcid:{provider_call_id}"

    @property
    def _pods(self) -> str:
        return f"{PREFIX}pods"

    async def claim(self, call_id: str) -> str | None:
        """None when this pod now owns the callId; else the pod that already does."""
        key = self._call(call_id)
        if await self.r.set(key, self.addr, nx=True, ex=KEY_TTL_S):
            return None
        owner = _s(await self.r.get(key))
        if owner and owner != self.addr:
            return owner
        # Expired in between, or a callId this pod placed and has since forgotten: ours.
        await self.r.set(key, self.addr, ex=KEY_TTL_S)
        return None

    async def bind(self, call_id: str, provider_call_id: str) -> None:
        for attempt in range(3):
            try:
                await self.r.set(self._pcid(provider_call_id), self.addr, ex=KEY_TTL_S)
                return
            except Exception as e:  # noqa: BLE001
                if attempt == 2:
                    log.warning("provider call id not shared", callId=call_id, error=type(e).__name__)

    async def release(self, call_id: str) -> None:
        try:
            key = self._call(call_id)
            if _s(await self.r.get(key)) == self.addr:
                await self.r.delete(key)
        except Exception as e:  # noqa: BLE001
            log.warning("call route not released", callId=call_id, error=type(e).__name__)

    async def owner(self, call_id: str | None = None, provider_call_id: str | None = None) -> str | None:
        try:
            if provider_call_id:
                found = _s(await self.r.get(self._pcid(provider_call_id)))
                if found:
                    return found
            if call_id:
                return _s(await self.r.get(self._call(call_id))) or None
        except Exception as e:  # noqa: BLE001
            log.warning("call route lookup failed", callId=call_id, error=type(e).__name__)
        return None

    async def _peers(self) -> dict[str, dict[str, Any]]:
        """Live peers (not this pod) by address; forgets pods silent for POD_FORGET_S."""
        rows = await self.r.hgetall(self._pods)
        now = self.clock()
        live: dict[str, dict[str, Any]] = {}
        gone: list[str] = []
        for raw_addr, raw in rows.items():
            addr = _s(raw_addr)
            try:
                info = json.loads(_s(raw))
                age = now - float(info["at"])
            except (ValueError, KeyError, TypeError):
                gone.append(addr)
                continue
            if age > POD_FORGET_S:
                gone.append(addr)
            elif age <= POD_STALE_S and addr != self.addr:
                live[addr] = info
        if gone:
            await self.r.hdel(self._pods, *gone)
        self.alone = not live
        return live

    async def advertise(self, active: int, capacity: int) -> None:
        """`capacity` 0 = not taking spilled calls (warming up, or stopping)."""
        try:
            await self.r.hset(self._pods, self.addr, json.dumps({"active": active, "max": capacity, "at": self.clock()}))
            await self._peers()
        except Exception as e:  # noqa: BLE001
            log.warning("pod not advertised", error=type(e).__name__)

    async def spare_peer(self) -> str | None:
        """The live peer with the most free slots, or None."""
        try:
            peers = await self._peers()
        except Exception as e:  # noqa: BLE001
            log.warning("peers unavailable", error=type(e).__name__)
            return None
        best, free = None, 0
        for addr, info in peers.items():
            f = int(info.get("max") or 0) - int(info.get("active") or 0)
            if f > free:
                best, free = addr, f
        return best

    async def leave(self) -> None:
        try:
            await self.r.hdel(self._pods, self.addr)
        except Exception:  # noqa: BLE001
            pass

    async def close(self) -> None:
        close = getattr(self.r, "aclose", None)
        if close is not None:
            try:
                await close()
            except Exception:  # noqa: BLE001
                pass
