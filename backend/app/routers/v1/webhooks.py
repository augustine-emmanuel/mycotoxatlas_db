# =============================================================================
# MycotoxAtlas — Webhook Router (Selar)
# backend/app/routers/v1/webhooks.py
#
# Prefix:  /api/v1/webhooks
# Auth:    HMAC signature verification only — no API key required
#
# Selar posts to:  POST /api/v1/webhooks/selar
# =============================================================================

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.payment_service import handle_webhook, verify_selar_signature
from app.database_async import get_async_db

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/webhooks",
    tags=["Webhooks"],
)


@router.post(
    "/selar",
    status_code=status.HTTP_200_OK,
    summary="Selar payment webhook",
    description=(
        "Receives payment events from Selar. "
        "Endpoint is authenticated via HMAC-SHA256 signature — "
        "do not call this directly."
    ),
    include_in_schema=False,   # hide from public OpenAPI docs
)
async def selar_webhook(
    request: Request,
    db:      AsyncSession = Depends(get_async_db),
    x_selar_signature: str = Header(
        ...,
        alias="X-Selar-Signature",
        description="HMAC-SHA256 signature from Selar",
    ),
):
    # ── Read raw bytes for signature verification ──────────────────────────────
    # Must read raw body BEFORE parsing JSON — signature is over raw bytes.
    raw_body = await request.body()

    # ── Verify signature ───────────────────────────────────────────────────────
    if not verify_selar_signature(raw_body, x_selar_signature):
        logger.warning(
            "selar.invalid_signature ip=%s",
            request.client.host if request.client else "unknown",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "success": False,
                "error": {
                    "code":    "INVALID_SIGNATURE",
                    "message": "Webhook signature verification failed",
                },
            },
        )

    # ── Parse JSON payload ─────────────────────────────────────────────────────
    try:
        payload = await request.json()
    except Exception as exc:
        logger.error("selar.invalid_json: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "success": False,
                "error": {
                    "code":    "INVALID_PAYLOAD",
                    "message": "Could not parse webhook payload as JSON",
                },
            },
        )

    # ── Handle event ───────────────────────────────────────────────────────────
    # Always return 200 to Selar — even on internal errors.
    # A non-200 response causes Selar to retry, which risks
    # duplicate key generation.
    try:
        result = await handle_webhook(db=db, payload=payload)
        logger.info(
            "selar.webhook_handled action=%s event=%s",
            result.get("action"), result.get("event"),
        )
        return result

    except Exception as exc:
        # Log but swallow — return 200 to prevent Selar retries
        logger.error("selar.webhook_unhandled_error: %s", exc, exc_info=True)
        return {
            "success": True,
            "action":  "error",
            "message": "Internal error — logged for investigation",
        }
