"""Async Redis cache & fail-open in-memory TTL cache helper (supports redis:// and TLS rediss://)."""

from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any, Dict, Optional, Tuple

from app.config import get_settings

logger = logging.getLogger("nivaran.cache")

_REDIS_CLIENTS: Dict[Tuple[int, str], Any] = {}
_MEM_LOCK = threading.Lock()
_MEM_CACHE: Dict[str, Tuple[float, str]] = {}
_MEM_MAX_ENTRIES = 2048

CACHE_KEY_CATEGORIES = "nivaran:meta:categories"
CACHE_KEY_DEPARTMENTS = "nivaran:meta:departments"
CACHE_KEY_ANALYTICS_PUBLIC = "nivaran:analytics:public"
CACHE_KEY_ANALYTICS_OFFICER = "nivaran:analytics:officer"
CACHE_KEY_GIS_PUBLIC = "nivaran:gis:public"
CACHE_KEY_GIS_OFFICER = "nivaran:gis:officer"


def get_redis_url() -> str:
    return (get_settings().redis_url or "").strip()


async def get_async_redis():
    """Return a shared async Redis client for the active event loop, or None when unconfigured."""
    url = get_redis_url()
    if not url:
        return None
    try:
        import asyncio
        import redis.asyncio as aioredis

        loop = asyncio.get_running_loop()
        cache_key = (id(loop), url)
        client = _REDIS_CLIENTS.get(cache_key)
        if client is None:
            kwargs: Dict[str, Any] = {
                "encoding": "utf-8",
                "decode_responses": True,
                "socket_connect_timeout": 1.0,
                "socket_timeout": 1.0,
                "retry_on_timeout": False,
            }
            if url.startswith("rediss://"):
                kwargs["ssl_cert_reqs"] = None
            client = aioredis.from_url(url, **kwargs)
            _REDIS_CLIENTS[cache_key] = client
        return client
    except Exception as exc:
        logger.warning("Redis async client init failed (failing open): %s", exc)
        return None


async def check_redis_ping(timeout_s: float = 1.0) -> bool:
    """Perform a fast bounded PING against configured Redis; returns False if unconfigured or unreachable."""
    import asyncio

    url = get_redis_url()
    if not url:
        return False
    client = await get_async_redis()
    if client is None:
        return False
    try:
        pong = await asyncio.wait_for(client.ping(), timeout=max(0.1, float(timeout_s)))
        return bool(pong)
    except Exception:
        return False


async def close_async_redis() -> None:
    """Close cached async Redis clients gracefully on shutdown."""
    for client in list(_REDIS_CLIENTS.values()):
        try:
            await client.aclose()
        except Exception:
            pass
    _REDIS_CLIENTS.clear()


def _mem_get(key: str) -> Optional[str]:
    now = time.monotonic()
    with _MEM_LOCK:
        item = _MEM_CACHE.get(key)
        if not item:
            return None
        expires_at, raw = item
        if expires_at <= now:
            _MEM_CACHE.pop(key, None)
            return None
        return raw


def _mem_set(key: str, raw: str, ttl_seconds: int) -> None:
    expires_at = time.monotonic() + max(1, ttl_seconds)
    with _MEM_LOCK:
        if len(_MEM_CACHE) >= _MEM_MAX_ENTRIES:
            oldest = next(iter(_MEM_CACHE), None)
            if oldest is not None:
                _MEM_CACHE.pop(oldest, None)
        _MEM_CACHE[key] = (expires_at, raw)


def _mem_delete(*keys: str) -> None:
    with _MEM_LOCK:
        for k in keys:
            if k.endswith("*"):
                prefix = k[:-1]
                for mk in [key for key in _MEM_CACHE.keys() if key.startswith(prefix)]:
                    _MEM_CACHE.pop(mk, None)
            else:
                _MEM_CACHE.pop(k, None)


def clear_local_cache() -> None:
    """Clear in-process cache (useful in tests and after full dataset reloads)."""
    with _MEM_LOCK:
        _MEM_CACHE.clear()


async def cache_get_json(key: str) -> Optional[Any]:
    """Fetch cached JSON payload from Redis (fail-open) or local TTL cache."""
    client = await get_async_redis()
    if client is not None:
        try:
            raw = await client.get(key)
            if raw is not None:
                return json.loads(raw)
        except Exception as exc:
            logger.warning("Redis cache GET failed for %s (failing open): %s", key, exc)

    raw_local = _mem_get(key)
    if raw_local is not None:
        try:
            return json.loads(raw_local)
        except Exception:
            return None
    return None


async def cache_set_json(key: str, value: Any, ttl_seconds: int = 30) -> None:
    """Store JSON payload in Redis (fail-open) and local TTL fallback."""
    try:
        raw = json.dumps(value, default=str)
    except Exception:
        return

    _mem_set(key, raw, ttl_seconds)
    client = await get_async_redis()
    if client is not None:
        try:
            await client.set(key, raw, ex=max(1, int(ttl_seconds)))
        except Exception as exc:
            logger.warning("Redis cache SET failed for %s (failing open): %s", key, exc)


async def cache_delete(*keys: str) -> None:
    """Invalidate one or more cache keys (supporting trailing '*' prefix) across local memory and Redis."""
    if not keys:
        return
    _mem_delete(*keys)
    client = await get_async_redis()
    if client is not None:
        try:
            exact_keys = [k for k in keys if not k.endswith("*")]
            prefix_keys = [k for k in keys if k.endswith("*")]
            if exact_keys:
                await client.delete(*exact_keys)
            for pattern in prefix_keys:
                matched = [k async for k in client.scan_iter(match=pattern)]
                if matched:
                    await client.delete(*matched)
        except Exception as exc:
            logger.warning("Redis cache DELETE failed (failing open): %s", exc)


async def invalidate_grievance_caches(include_metadata: bool = False) -> None:
    """Invalidate KPI, GIS, and analytics caches (plus metadata on CSV dataset upload)."""
    keys = [
        CACHE_KEY_ANALYTICS_PUBLIC,
        CACHE_KEY_ANALYTICS_OFFICER,
        f"{CACHE_KEY_ANALYTICS_OFFICER}:*",
        CACHE_KEY_GIS_PUBLIC,
        CACHE_KEY_GIS_OFFICER,
    ]
    if include_metadata:
        keys.extend([CACHE_KEY_CATEGORIES, CACHE_KEY_DEPARTMENTS, "nivaran:meta:categories_map"])
        try:
            from app.database import invalidate_metadata_caches_sync

            invalidate_metadata_caches_sync()
        except Exception:
            pass
    await cache_delete(*keys)


async def reserve_idempotency_key_redis(
    idem_key: str, grievance_id: str, ttl_seconds: int = 86400
) -> Tuple[bool, str]:
    """
    Atomically reserve idempotency key in Redis via SET NX EX.
    Returns (is_new, stored_grievance_id). Falls back to (True, grievance_id) if Redis is absent/down.
    """
    client = await get_async_redis()
    if client is None:
        return True, grievance_id
    redis_key = f"nivaran:idem:{idem_key}"
    try:
        created = await client.set(redis_key, grievance_id, ex=ttl_seconds, nx=True)
        if created:
            return True, grievance_id
        existing_gid = await client.get(redis_key)
        return False, existing_gid or grievance_id
    except Exception as exc:
        logger.warning("Redis idempotency reservation failed (falling back to DB): %s", exc)
        return True, grievance_id
