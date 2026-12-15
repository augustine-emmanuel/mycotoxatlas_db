# =============================================================================
# MycotoxAtlas — Tier-Aware Rate Limit Middleware
# backend/app/middleware/rate_limit.py
#
# Runs after ApiKeyMiddleware — reads request.state.api_tier set by auth.py.
# Only applies to /api/v1/public/ routes.
# The existing RateLimitMiddleware in security.py continues to protect
# all other /api/ routes unchanged.
# =============================================================================

from __future__ import annotations

import logging
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Optional

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.security import client_ip
from settings import settings

logger = logging.getLogger(__name__)

_GUARDED_PREFIX = "/api/v1/public/"

# ── Rate limits per tier (requests / window) ──────────────────────────────────
# Read from settings so they are configurable without code changes.

def _limits() -> dict[str, int]:
    return {
        "public":        settings.RATE_LIMIT_PUBLIC,        # 30
        "researcher":    settings.RATE_LIMIT_RESEARCHER,     # 120
        "institutional": settings.RATE_LIMIT_INSTITUTIONAL,  # 1000
    }

WINDOW_SECONDS = 60


def _error(retry_after: int) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={
            "success": False,
            "error": {
                "code":    "RATE_LIMIT_EXCEEDED",
                "message": (
                    f"Rate limit exceeded. "
                    f"Retry after {retry_after} seconds."
                ),
            },
        },
        headers={"Retry-After": str(retry_after)},
    )


def _bucket_key(request: Request, tier: str, key_id: Optional[str]) -> str:
    """
    Build a per-entity rate limit bucket key.

    Authenticated requests:  bucket by api_key_id  (fair per key)
    Public requests:         bucket by IP           (fair per visitor)
    """
    if key_id:
        return f"pub:{tier}:{key_id}"
    return f"pub:{tier}:{client_ip(request)}"


class PublicApiRateLimitMiddleware(BaseHTTPMiddleware):
    """
    Sliding-window rate limiter for /api/v1/public/ routes.

    Reads `request.state.api_tier` and `request.state.api_key_id`
    set by ApiKeyMiddleware — must be added to the app AFTER
    ApiKeyMiddleware so Starlette executes them in the right order.

    Bucket strategy:
    - Authenticated keys  → bucketed by key ID (not IP)
      Institutional users behind a shared NAT get their full quota each.
    - Public (no key)     → bucketed by IP
    """

    def __init__(self, app):
        super().__init__(app)
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    async def dispatch(self, request: Request, call_next):
        if not request.url.path.startswith(_GUARDED_PREFIX):
            return await call_next(request)

        # ApiKeyMiddleware must have run first
        tier   = getattr(request.state, "api_tier",   "public")
        key_id = getattr(request.state, "api_key_id", None)
        limit  = _limits().get(tier, settings.RATE_LIMIT_PUBLIC)

        bucket_key = _bucket_key(request, tier, key_id)
        now        = time.time()
        cutoff     = now - WINDOW_SECONDS

        with self._lock:
            bucket = self._hits[bucket_key]
            # Evict timestamps outside the window
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= limit:
                retry_after = max(1, int(WINDOW_SECONDS - (now - bucket[0])))
                logger.info(
                    "rate_limit.exceeded tier=%s key_id=%s ip=%s",
                    tier, key_id, client_ip(request),
                )
                return _error(retry_after)

            bucket.append(now)

        response = await call_next(request)

        # Expose rate limit headers so API clients can self-throttle
        response.headers["X-RateLimit-Limit"]     = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(limit - len(self._hits[bucket_key]))
        response.headers["X-RateLimit-Window"]    = str(WINDOW_SECONDS)
        response.headers["X-RateLimit-Tier"]      = tier

        return response
