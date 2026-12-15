# =============================================================================
# MycotoxAtlas — Payment Service (Selar)
# backend/app/core/payment_service.py
#
# Responsibilities:
#   1. Verify Selar webhook HMAC signature
#   2. Parse and validate webhook payload
#   3. Determine API key tier from product ID
#   4. Trigger key generation (via api_key_service)
#   5. Handle renewals
#   6. Deliver key via email (SMTP)
# =============================================================================

from __future__ import annotations

import hashlib
import hmac
import logging
import smtplib
import ssl
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.api_key_service import (
    create_api_key,
    renew_api_key,
    to_public_out,
)
from app.models import ApiKeyTier
from settings import settings

logger = logging.getLogger(__name__)


# ── Selar webhook event types ──────────────────────────────────────────────────
# Selar fires these event types we care about:
#   purchase.completed   — new purchase
#   subscription.renewed — yearly renewal
#   subscription.cancelled

EVENT_PURCHASE  = "purchase.completed"
EVENT_RENEWAL   = "subscription.renewed"
EVENT_CANCELLED = "subscription.cancelled"


# ── Signature verification ─────────────────────────────────────────────────────

def verify_selar_signature(
    payload_bytes: bytes,
    signature:     str,
) -> bool:
    """
    Verify Selar webhook HMAC-SHA256 signature.

    Selar sends:  X-Selar-Signature: sha256=<hex_digest>
    We compute:   HMAC-SHA256(payload_bytes, SELAR_WEBHOOK_SECRET)

    Constant-time comparison prevents timing attacks.
    Returns False on any error — never raises.
    """
    try:
        expected = hmac.new(
            settings.SELAR_WEBHOOK_SECRET.encode("utf-8"),
            payload_bytes,
            hashlib.sha256,
        ).hexdigest()

        # Strip "sha256=" prefix if present
        received = signature.replace("sha256=", "").strip()

        return hmac.compare_digest(expected, received)
    except Exception as exc:
        logger.warning("selar.signature_verify_error: %s", exc)
        return False


# ── Tier resolution ────────────────────────────────────────────────────────────

def resolve_tier(selar_product_id: str) -> Optional[ApiKeyTier]:
    """
    Map Selar product ID to an API key tier.
    Returns None if the product ID is unrecognised.
    """
    mapping = {
        settings.SELAR_RESEARCHER_PRODUCT_ID:    ApiKeyTier.researcher,
        settings.SELAR_INSTITUTIONAL_PRODUCT_ID: ApiKeyTier.institutional,
    }
    return mapping.get(selar_product_id)


# ── Payload parsing ────────────────────────────────────────────────────────────

def parse_selar_payload(payload: dict) -> dict:
    """
    Extract and normalise the fields we need from a Selar webhook payload.

    Selar payload shape (simplified):
    {
        "event":      "purchase.completed",
        "data": {
            "order_id":   "SEL-12345",
            "product_id": "abc123",
            "customer": {
                "email": "researcher@univ.edu",
                "name":  "Dr. Amina Yusuf"
            },
            "amount":     15000,
            "currency":   "NGN",
            "created_at": "2024-01-15T10:30:00Z",
            "meta": {
                "organisation": "University of Lagos"   # optional custom field
            }
        }
    }
    """
    data     = payload.get("data", {})
    customer = data.get("customer", {})
    meta     = data.get("meta", {})

    return {
        "event":        payload.get("event", ""),
        "order_id":     data.get("order_id", ""),
        "product_id":   data.get("product_id", ""),
        "email":        customer.get("email", "").lower().strip(),
        "name":         customer.get("name", ""),
        "organisation": meta.get("organisation"),
        "amount":       float(data.get("amount", 0)),
        "currency":     data.get("currency", "NGN"),
        "paid_at":      _parse_dt(data.get("created_at")),
        # For renewals — Selar includes the original order ID
        "original_order_id": data.get("original_order_id"),
        "raw": payload,
    }


def _parse_dt(value: Optional[str]) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except Exception:
        return datetime.now(timezone.utc)


# ── Main handler ───────────────────────────────────────────────────────────────

async def handle_webhook(
    db:      AsyncSession,
    payload: dict,
) -> dict:
    """
    Central webhook handler. Called by the webhook router after
    signature verification.

    Returns a result dict with:
        success:  bool
        event:    str
        action:   str  (created | renewed | ignored | error)
        message:  str
    """
    parsed = parse_selar_payload(payload)
    event  = parsed["event"]

    logger.info(
        "selar.webhook event=%s order=%s email=%s",
        event, parsed["order_id"], parsed["email"],
    )

    # ── New purchase ───────────────────────────────────────────────────────────
    if event == EVENT_PURCHASE:
        return await _handle_purchase(db, parsed)

    # ── Renewal ────────────────────────────────────────────────────────────────
    if event == EVENT_RENEWAL:
        return await _handle_renewal(db, parsed)

    # ── Cancellation — mark for info, no key action needed ────────────────────
    if event == EVENT_CANCELLED:
        logger.info(
            "selar.subscription_cancelled order=%s email=%s",
            parsed["order_id"], parsed["email"],
        )
        return {
            "success": True,
            "event":   event,
            "action":  "ignored",
            "message": "Cancellation noted — key remains active until expiry",
        }

    # Unknown event — acknowledge to prevent Selar retries
    logger.warning("selar.unknown_event event=%s", event)
    return {
        "success": True,
        "event":   event,
        "action":  "ignored",
        "message": f"Event {event!r} not handled",
    }


async def _handle_purchase(db: AsyncSession, parsed: dict) -> dict:
    tier = resolve_tier(parsed["product_id"])
    if tier is None:
        logger.error(
            "selar.unknown_product product_id=%s order=%s",
            parsed["product_id"], parsed["order_id"],
        )
        return {
            "success": False,
            "event":   EVENT_PURCHASE,
            "action":  "error",
            "message": f"Unknown product ID: {parsed['product_id']}",
        }

    if not parsed["email"]:
        logger.error("selar.missing_email order=%s", parsed["order_id"])
        return {
            "success": False,
            "event":   EVENT_PURCHASE,
            "action":  "error",
            "message": "No customer email in payload",
        }

    try:
        api_key, plain_key = await create_api_key(
            db               = db,
            email            = parsed["email"],
            tier             = tier,
            selar_order_id   = parsed["order_id"],
            selar_product_id = parsed["product_id"],
            amount_paid      = parsed["amount"],
            currency         = parsed["currency"],
            paid_at          = parsed["paid_at"],
            organisation     = parsed["organisation"],
        )
    except ValueError as exc:
        # Duplicate webhook — idempotency guard fired
        logger.warning("selar.duplicate_webhook: %s", exc)
        return {
            "success": True,
            "event":   EVENT_PURCHASE,
            "action":  "ignored",
            "message": str(exc),
        }

    # Deliver key via email — plain_key exists only in this scope
    await _send_key_email(
        to_email   = parsed["email"],
        name       = parsed["name"],
        plain_key  = plain_key,
        tier       = tier,
        expires_at = api_key.expires_at,
    )

    logger.info(
        "selar.key_issued prefix=%s tier=%s email=%s",
        api_key.key_prefix, tier, parsed["email"],
    )
    return {
        "success": True,
        "event":   EVENT_PURCHASE,
        "action":  "created",
        "message": f"API key issued to {parsed['email']}",
    }


async def _handle_renewal(db: AsyncSession, parsed: dict) -> dict:
    original_order_id = parsed.get("original_order_id")
    if not original_order_id:
        logger.error(
            "selar.renewal_missing_original_order order=%s",
            parsed["order_id"],
        )
        return {
            "success": False,
            "event":   EVENT_RENEWAL,
            "action":  "error",
            "message": "Renewal payload missing original_order_id",
        }

    try:
        api_key = await renew_api_key(
            db               = db,
            selar_order_id   = original_order_id,
            new_order_id     = parsed["order_id"],
            selar_product_id = parsed["product_id"],
            amount_paid      = parsed["amount"],
            currency         = parsed["currency"],
            paid_at          = parsed["paid_at"],
            webhook_payload  = parsed["raw"],
        )
    except ValueError as exc:
        logger.error("selar.renewal_failed: %s", exc)
        return {
            "success": False,
            "event":   EVENT_RENEWAL,
            "action":  "error",
            "message": str(exc),
        }

    await _send_renewal_email(
        to_email   = parsed["email"],
        name       = parsed["name"],
        key_prefix = api_key.key_prefix,
        tier       = api_key.tier,
        expires_at = api_key.expires_at,
    )

    logger.info(
        "selar.key_renewed prefix=%s new_expiry=%s",
        api_key.key_prefix, api_key.expires_at.isoformat(),
    )
    return {
        "success": True,
        "event":   EVENT_RENEWAL,
        "action":  "renewed",
        "message": f"Key {api_key.key_prefix}... renewed until {api_key.expires_at.date()}",
    }


# ── Email delivery ─────────────────────────────────────────────────────────────

async def _send_key_email(
    to_email:  str,
    name:      str,
    plain_key: str,
    tier:      ApiKeyTier,
    expires_at: datetime,
) -> None:
    """
    Send the plain API key to the buyer.
    This is the ONLY time the plain key is transmitted — it is not stored.
    """
    tier_label = "Researcher" if tier == ApiKeyTier.researcher else "Institutional"
    rate_limit = (
        settings.RATE_LIMIT_RESEARCHER
        if tier == ApiKeyTier.researcher
        else settings.RATE_LIMIT_INSTITUTIONAL
    )

    subject = "Your MycotoxAtlas API Key"
    html_body = f"""
<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">

  <h2 style="color: #2d5a27;">Your MycotoxAtlas API Key</h2>

  <p>Dear {name or 'Researcher'},</p>

  <p>Thank you for subscribing to the MycotoxAtlas Public API.
     Your API key is ready.</p>

  <div style="background:#f4f4f4; border-left:4px solid #2d5a27;
              padding:16px; margin:20px 0; font-family:monospace;">
    <strong>API Key:</strong><br>
    <span style="font-size:14px; word-break:break-all;">{plain_key}</span>
  </div>

  <p><strong>⚠️ Save this key now.</strong>
     For security reasons, we do not store your key and cannot recover it.
     If you lose it, you will need to contact us for a replacement.</p>

  <table style="border-collapse:collapse; width:100%; margin:20px 0;">
    <tr style="background:#f9f9f9;">
      <td style="padding:8px; border:1px solid #ddd;"><strong>Tier</strong></td>
      <td style="padding:8px; border:1px solid #ddd;">{tier_label}</td>
    </tr>
    <tr>
      <td style="padding:8px; border:1px solid #ddd;"><strong>Rate limit</strong></td>
      <td style="padding:8px; border:1px solid #ddd;">{rate_limit} requests/minute</td>
    </tr>
    <tr style="background:#f9f9f9;">
      <td style="padding:8px; border:1px solid #ddd;"><strong>Expires</strong></td>
      <td style="padding:8px; border:1px solid #ddd;">{expires_at.strftime('%B %d, %Y')}</td>
    </tr>
  </table>

  <h3>How to use your key</h3>

  <p><strong>Option 1 — Authorization header (recommended):</strong></p>
  <pre style="background:#f4f4f4; padding:12px; border-radius:4px;">
curl -H "Authorization: Bearer {plain_key}" \\
     "{settings.FRONTEND_BASE_URL}/api/v1/public/occurrences?country=NG"</pre>

  <p><strong>Option 2 — X-API-Key header:</strong></p>
  <pre style="background:#f4f4f4; padding:12px; border-radius:4px;">
curl -H "X-API-Key: {plain_key}" \\
     "{settings.FRONTEND_BASE_URL}/api/v1/public/studies"</pre>

  <p>Full API documentation:
     <a href="{settings.FRONTEND_BASE_URL}/api/docs">
       {settings.FRONTEND_BASE_URL}/api/docs
     </a>
  </p>

  <hr style="border:none; border-top:1px solid #eee; margin:30px 0;">
  <p style="color:#666; font-size:12px;">
    MycotoxAtlas — Africa Centre of Excellence for Mycotoxin and Food Safety<br>
    Federal University of Technology Minna, Nigeria
  </p>

</body>
</html>
"""
    await _send_email(to_email, subject, html_body)


async def _send_renewal_email(
    to_email:  str,
    name:      str,
    key_prefix: str,
    tier:      ApiKeyTier,
    expires_at: datetime,
) -> None:
    """Renewal confirmation — no key in this email, key is unchanged."""
    subject   = "MycotoxAtlas API Subscription Renewed"
    html_body = f"""
<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; max-width:600px; margin:0 auto; padding:20px;">

  <h2 style="color: #2d5a27;">Subscription Renewed</h2>

  <p>Dear {name or 'Researcher'},</p>

  <p>Your MycotoxAtlas API subscription has been renewed successfully.
     Your existing API key continues to work — no changes needed.</p>

  <table style="border-collapse:collapse; width:100%; margin:20px 0;">
    <tr style="background:#f9f9f9;">
      <td style="padding:8px; border:1px solid #ddd;"><strong>Key</strong></td>
      <td style="padding:8px; border:1px solid #ddd;">{key_prefix}...</td>
    </tr>
    <tr>
      <td style="padding:8px; border:1px solid #ddd;"><strong>New expiry</strong></td>
      <td style="padding:8px; border:1px solid #ddd;">{expires_at.strftime('%B %d, %Y')}</td>
    </tr>
  </table>

  <p>Thank you for continuing to support open mycotoxin data in Africa.</p>

  <hr style="border:none; border-top:1px solid #eee; margin:30px 0;">
  <p style="color:#666; font-size:12px;">
    MycotoxAtlas — Africa Centre of Excellence for Mycotoxin and Food Safety<br>
    Federal University of Technology Minna, Nigeria
  </p>

</body>
</html>
"""
    await _send_email(to_email, subject, html_body)


async def _send_email(to_email: str, subject: str, html_body: str) -> None:
    """
    Send email via configured SMTP.
    Skips silently if SMTP_HOST is blank (dev mode).
    Logs errors but never raises — a failed email must not
    cause the webhook handler to return a non-200 response,
    which would trigger Selar retries and potentially duplicate keys.
    """
    if not settings.SMTP_HOST:
        logger.info("smtp.disabled — skipping email to %s", to_email)
        return

    try:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"]    = settings.SMTP_FROM
        msg["To"]      = to_email
        msg.attach(MIMEText(html_body, "html"))

        context = ssl.create_default_context()
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT) as server:
            server.ehlo()
            server.starttls(context=context)
            server.login(settings.SMTP_USER, settings.SMTP_PASS)
            server.sendmail(settings.SMTP_FROM, to_email, msg.as_string())

        logger.info("email.sent to=%s subject=%r", to_email, subject)

    except Exception as exc:
        logger.error("email.failed to=%s error=%s", to_email, exc)
