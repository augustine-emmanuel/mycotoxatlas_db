# =============================================================================
# MycotoxAtlas — API Key Service
# backend/app/core/api_key_service.py
# =============================================================================

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ApiKey, ApiKeyStatus, ApiKeyTier, ApiSubscription
from app.schemas import ApiKeyPublicOut, ApiKeyStatusOut
from settings import settings

logger = logging.getLogger(__name__)


# ── Constants ─────────────────────────────────────────────────────────────────

KEY_BYTES        = 32          # 32 random bytes → 43-char base64url string
SUBSCRIPTION_DAYS = 365        # yearly subscription
BCRYPT_ROUNDS    = 12          # work factor — tune if key validation becomes slow


# ── Key generation ─────────────────────────────────────────────────────────────

def generate_plain_key() -> str:
    """
    Generate a cryptographically secure plain API key.

    Format: mta_<43 chars base64url>
    Example: mta_aB3xQ9zR2kLmNpQsVwXyZtUvHjFgDcEo1I

    The plain key is returned ONCE and never stored.
    Only the bcrypt hash is persisted to the database.
    """
    random_part = secrets.token_urlsafe(KEY_BYTES)
    return f"{settings.API_KEY_PREFIX}{random_part}"


def hash_key(plain_key: str) -> str:
    """
    Bcrypt-hash a plain API key for storage.
    Bcrypt is intentionally slow — protects against DB compromise.
    """
    return bcrypt.hashpw(
        plain_key.encode("utf-8"),
        bcrypt.gensalt(rounds=BCRYPT_ROUNDS),
    ).decode("utf-8")


def verify_key(plain_key: str, key_hash: str) -> bool:
    """
    Constant-time comparison of plain key against stored bcrypt hash.
    Returns False on any exception — never raises.
    """
    try:
        return bcrypt.checkpw(
            plain_key.encode("utf-8"),
            key_hash.encode("utf-8"),
        )
    except Exception:
        return False


def extract_prefix(plain_key: str) -> str:
    """
    Return the first 16 characters of the plain key.
    Shown in dashboard — lets users identify their key without exposing it.
    """
    return plain_key[:16]


# ── HMAC fast-path lookup helper ──────────────────────────────────────────────
# Bcrypt on every request would be ~100ms per call — too slow for middleware.
# Strategy:
#   1. Derive a fast HMAC-SHA256 lookup token from the plain key + server secret.
#   2. Store this token in Redis with the key metadata after first validation.
#   3. Middleware checks Redis first; only falls back to bcrypt on cache miss.

def derive_lookup_token(plain_key: str) -> str:
    """
    HMAC-SHA256(plain_key, API_KEY_SALT) → hex string used as Redis cache key.
    This is NOT the stored hash — it is only used as a fast Redis lookup index.
    """
    return hmac.new(
        settings.API_KEY_SALT.encode("utf-8"),
        plain_key.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


# ── Database operations ────────────────────────────────────────────────────────

async def create_api_key(
    db:              AsyncSession,
    email:           str,
    tier:            ApiKeyTier,
    selar_order_id:  str,
    selar_product_id: str,
    amount_paid:     float,
    currency:        str,
    paid_at:         datetime,
    organisation:    Optional[str] = None,
) -> tuple[ApiKey, str]:
    """
    Generate and persist a new API key record.

    Returns (ApiKey ORM instance, plain_key).
    The plain_key must be emailed to the buyer immediately —
    it cannot be recovered after this function returns.

    Raises ValueError if selar_order_id already exists (duplicate webhook).
    """
    # ── idempotency check ─────────────────────────────────────────────────────
    existing = await db.scalar(
        select(ApiKey).where(ApiKey.selar_order_id == selar_order_id)
    )
    if existing:
        raise ValueError(
            f"Duplicate webhook: order {selar_order_id} already processed"
        )

    # ── generate key material ─────────────────────────────────────────────────
    plain_key  = generate_plain_key()
    key_hash   = hash_key(plain_key)
    key_prefix = extract_prefix(plain_key)

    now        = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=SUBSCRIPTION_DAYS)

    # ── persist key ───────────────────────────────────────────────────────────
    api_key = ApiKey(
        key_hash      = key_hash,
        key_prefix    = key_prefix,
        tier          = tier,
        status        = ApiKeyStatus.active,
        email         = email.lower().strip(),
        organisation  = organisation,
        created_at    = now,
        expires_at    = expires_at,
        selar_order_id = selar_order_id,
    )
    db.add(api_key)
    await db.flush()   # get id without committing

    # ── persist subscription record ───────────────────────────────────────────
    subscription = ApiSubscription(
        api_key_id       = api_key.id,
        selar_order_id   = selar_order_id,
        selar_product_id = selar_product_id,
        amount_paid      = amount_paid,
        currency         = currency,
        paid_at          = paid_at,
        period_start     = now,
        period_end       = expires_at,
        webhook_payload  = {},   # caller patches this after function returns
    )
    db.add(subscription)
    await db.commit()
    await db.refresh(api_key)

    logger.info(
        "api_key.created prefix=%s tier=%s email=%s order=%s",
        key_prefix, tier, email, selar_order_id,
    )
    return api_key, plain_key


async def renew_api_key(
    db:              AsyncSession,
    selar_order_id:  str,
    new_order_id:    str,
    selar_product_id: str,
    amount_paid:     float,
    currency:        str,
    paid_at:         datetime,
    webhook_payload: dict,
) -> ApiKey:
    """
    Extend an existing key by SUBSCRIPTION_DAYS on renewal payment.
    Looks up the key by the original selar_order_id stored on the key record.

    Raises ValueError if no key is found for the original order.
    """
    api_key = await db.scalar(
        select(ApiKey).where(ApiKey.selar_order_id == selar_order_id)
    )
    if not api_key:
        raise ValueError(
            f"Renewal failed: no key found for original order {selar_order_id}"
        )

    now        = datetime.now(timezone.utc)
    # If key already expired, renew from today; otherwise extend from expiry
    base       = max(api_key.expires_at, now)
    new_expiry = base + timedelta(days=SUBSCRIPTION_DAYS)

    await db.execute(
        update(ApiKey)
        .where(ApiKey.id == api_key.id)
        .values(
            expires_at = new_expiry,
            status     = ApiKeyStatus.active,   # reactivate if was expired
        )
    )

    subscription = ApiSubscription(
        api_key_id       = api_key.id,
        selar_order_id   = new_order_id,
        selar_product_id = selar_product_id,
        amount_paid      = amount_paid,
        currency         = currency,
        paid_at          = paid_at,
        period_start     = now,
        period_end       = new_expiry,
        webhook_payload  = webhook_payload,
    )
    db.add(subscription)
    await db.commit()
    await db.refresh(api_key)

    logger.info(
        "api_key.renewed prefix=%s new_expiry=%s order=%s",
        api_key.key_prefix, new_expiry.isoformat(), new_order_id,
    )
    return api_key


async def revoke_api_key(
    db:           AsyncSession,
    key_prefix:   str,
    reason:       str = "admin_revoked",
) -> bool:
    """
    Revoke a key by its prefix. Returns True if a key was found and revoked.
    Called by admin endpoints — not exposed publicly.
    """
    now = datetime.now(timezone.utc)
    result = await db.execute(
        update(ApiKey)
        .where(ApiKey.key_prefix == key_prefix)
        .where(ApiKey.status != ApiKeyStatus.revoked)
        .values(
            status        = ApiKeyStatus.revoked,
            revoked_at    = now,
            revoke_reason = reason,
        )
    )
    await db.commit()
    revoked = result.rowcount > 0
    if revoked:
        logger.warning("api_key.revoked prefix=%s reason=%s", key_prefix, reason)
    return revoked


async def validate_key_db(
    db:        AsyncSession,
    plain_key: str,
) -> Optional[ApiKey]:
    """
    Validate a plain API key against the database.

    This is the SLOW path (bcrypt) — only called on Redis cache miss.
    On success, caller should cache the result in Redis.

    Returns the ApiKey if valid and active, else None.
    """
    if not plain_key.startswith(settings.API_KEY_PREFIX):
        return None

    # Fetch all active, non-expired keys — we must bcrypt-check each hash.
    # In practice the candidate set is small; most invalid keys are caught
    # by the prefix check and Redis cache miss before reaching here.
    #
    # If key volume grows large, add a secondary fast index:
    # store HMAC(plain_key) as a separate indexed column.
    result = await db.execute(
        select(ApiKey).where(
            ApiKey.status     == ApiKeyStatus.active,
            ApiKey.expires_at >  datetime.now(timezone.utc),
        )
    )
    candidates = result.scalars().all()

    for candidate in candidates:
        if verify_key(plain_key, candidate.key_hash):
            return candidate

    return None


async def touch_key(
    db:      AsyncSession,
    key_id:  str,
) -> None:
    """
    Update last_used_at and increment total_requests.
    Called async after every authenticated request — fire and forget.
    """
    await db.execute(
        update(ApiKey)
        .where(ApiKey.id == key_id)
        .values(
            last_used_at   = datetime.now(timezone.utc),
            total_requests = ApiKey.total_requests + 1,
        )
    )
    await db.commit()


# ── Schema helpers ─────────────────────────────────────────────────────────────

def to_public_out(api_key: ApiKey, plain_key: Optional[str] = None) -> ApiKeyPublicOut:
    return ApiKeyPublicOut(
        key_prefix = api_key.key_prefix,
        tier       = api_key.tier,
        email      = api_key.email,
        expires_at = api_key.expires_at,
        created_at = api_key.created_at,
        plain_key  = plain_key,   # None except at creation moment
    )


def to_status_out(api_key: ApiKey) -> ApiKeyStatusOut:
    return ApiKeyStatusOut(
        key_prefix     = api_key.key_prefix,
        tier           = api_key.tier,
        status         = api_key.status,
        expires_at     = api_key.expires_at,
        last_used_at   = api_key.last_used_at,
        total_requests = api_key.total_requests,
    )
