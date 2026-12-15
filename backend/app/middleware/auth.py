# =============================================================================
# MycotoxAtlas — API Key Authentication Middleware
# backend/app/middleware/auth.py
#
# Runs only on /api/v1/public/ routes.
# Leaves all other routes (internal, auth, webhooks) untouched.
# =============================================================================

from __future__ import annotations

import hashlib
import json
import logging
import time
from datetime import datetime, timezone
from typing import Optional

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.api_key_service import (
    derive_lookup_token,
    validate_key_db,
    touch_key,
)
from app.database_async import AsyncSessionLocal
from app.models import ApiKey
from settings import settings

logger = logging.getLogger(__name__)

# ── Route prefixes this middleware guards ─────────────────────────────────────
_GUARDED_PREFIX  = "/api/v1/public/"
_WEBHOOK_PREFIX  = "/api/v1/webhooks/"   # excluded — has its own HMAC auth

# ── Redis key templates ───────────────────────────────────────────────────────
# mta:apikey:{lookup_token} → JSON-serialised key metadata
# mta:ratelimit:{tier}:{lookup_token} → sliding window counter (in rate_limit.py)
_CACHE_KEY_TPL   = "mta:apikey:{token}"
_CACHE_TTL       = 300   # 5 min — re-validate against DB every 5 min


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"success": False, "error": {"code": code, "message": message}},
    )


def _hash_ip(ip: str) -> str:
    """SHA-256 of remote IP — stored in request log, never the raw IP."""
    return hashlib.sha256(ip.encode()).hexdigest()


def _extract_key(request: Request) -> Optional[str]:
    """
    Accept the API key from either:
      1. Authorization: Bearer mta_xxxx   (preferred)
      2. X-API-Key: mta_xxxx             (fallback for simple clients)
    """
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        candidate = auth_header[7:].strip()
        if candidate.startswith(settings.API_KEY_PREFIX):
            return candidate

    x_key = request.headers.get("X-API-Key", "").strip()
    if x_key.startswith(settings.API_KEY_PREFIX):
        return x_key

    return None


async def _resolve_key_from_cache(plain_key: str) -> Optional[dict]:
    """
    Fast path — check Redis for cached key metadata.
    Returns dict with tier/status/expires_at/id or None on miss.
    """
    try:
        from app.cache import redis_client
        token     = derive_lookup_token(plain_key)
        cache_key = _CACHE_KEY_TPL.format(token=token)
        raw       = await redis_client.get(cache_key)
        if raw:
            return json.loads(raw)
    except Exception as exc:
        logger.warning("Redis key cache read failed: %s", exc)
    return None


async def _cache_key_metadata(plain_key: str, api_key: ApiKey) -> None:
    """
    Store key metadata in Redis after a successful DB validation.
    Only non-sensitive fields are cached — no hash, no email.
    """
    try:
        from app.cache import redis_client
        token     = derive_lookup_token(plain_key)
        cache_key = _CACHE_KEY_TPL.format(token=token)
        payload   = json.dumps({
            "id":         api_key.id,
            "tier":       api_key.tier,
            "status":     api_key.status,
            "expires_at": api_key.expires_at.isoformat(),
        })
        await redis_client.setex(cache_key, _CACHE_TTL, payload)
    except Exception as exc:
        logger.warning("Redis key cache write failed: %s", exc)


async def _invalidate_key_cache(plain_key: str) -> None:
    """Call this after revoke or expiry to evict the cached entry."""
    try:
        from app.cache import redis_client
        token     = derive_lookup_token(plain_key)
        cache_key = _CACHE_KEY_TPL.format(token=token)
        await redis_client.delete(cache_key)
    except Exception as exc:
        logger.warning("Redis key cache invalidation failed: %s", exc)


class ApiKeyMiddleware(BaseHTTPMiddleware):
    """
    Middleware for /api/v1/public/* routes.

    Flow:
        1. Skip if not a guarded route.
        2. Extract key from Authorization or X-API-Key header.
        3. No key → attach 'public' tier; continue (rate limiter handles cap).
        4. Key present → Redis lookup (fast) → DB bcrypt (slow, cache miss only).
        5. Invalid/expired/revoked key → 401.
        6. Valid key → attach key metadata to request.state for rate limiter.
        7. Fire-and-forget: update last_used_at and total_requests.
    """

    async def dispatch(self, request: Request, call_next):
        path = request.url.path

        # ── Skip non-public routes ────────────────────────────────────────────
        if not path.startswith(_GUARDED_PREFIX):
            return await call_next(request)

        plain_key = _extract_key(request)

        # ── Unauthenticated (public tier) ─────────────────────────────────────
        if plain_key is None:
            request.state.api_tier    = "public"
            request.state.api_key_id  = None
            return await call_next(request)

        # ── Fast path: Redis cache ────────────────────────────────────────────
        cached = await _resolve_key_from_cache(plain_key)
        if cached:
            expires_at = datetime.fromisoformat(cached["expires_at"])
            if cached["status"] != "active" or expires_at < datetime.now(timezone.utc):
                return _error(401, "KEY_EXPIRED", "API key has expired or been revoked")

            request.state.api_tier   = cached["tier"]
            request.state.api_key_id = cached["id"]
            # async touch — do not await, fire and forget
            request.state.touch_id   = cached["id"]
            return await call_next(request)

        # ── Slow path: DB bcrypt validation ───────────────────────────────────
        t0 = time.perf_counter()
        async with AsyncSessionLocal() as db:
            api_key = await validate_key_db(db, plain_key)
            elapsed = (time.perf_counter() - t0) * 1000
            logger.debug("bcrypt validation %.1f ms", elapsed)

            if api_key is None:
                return _error(401, "KEY_INVALID", "Invalid API key")

            if not api_key.is_active:
                return _error(401, "KEY_EXPIRED", "API key has expired or been revoked")

            # Cache for next request
            await _cache_key_metadata(plain_key, api_key)

            request.state.api_tier   = api_key.tier
            request.state.api_key_id = api_key.id

            response = await call_next(request)

            # Fire-and-forget usage tracking
            try:
                await touch_key(db, api_key.id)
            except Exception as exc:
                logger.warning("touch_key failed: %s", exc)

            return response
