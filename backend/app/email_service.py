"""
MycoToxAtlas — Email service
────────────────────────────
Thin abstraction over Brevo (primary) and AWS SES (fallback/alternative).
Router: controlled by settings.EMAIL_BACKEND = "brevo" | "ses" | "smtp" | ""

Usage:
    from app.email_service import send_email
    send_email(to_email, to_name, subject, html_body)
"""
from __future__ import annotations

import logging
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Public interface
# ---------------------------------------------------------------------------

def send_email(
    to_email: str,
    to_name:  str,
    subject:  str,
    html:     str,
    text:     Optional[str] = None,
    
) -> bool:
    """
    Send a transactional email. Returns True on success, False on failure.
    Never raises — errors are logged and swallowed so callers never crash.
    """
    from settings import settings   # local import to avoid circular deps

    backend = (settings.EMAIL_BACKEND or "").lower()

    if not backend:
        logger.info("Email backend disabled — skipping send to %s", to_email)
        return False

    try:
        if backend == "brevo":
            return _send_brevo(settings, to_email, to_name, subject, html, text)
        elif backend == "ses":
            return _send_ses(settings, to_email, to_name, subject, html, text)
        elif backend == "smtp":
            return _send_smtp(settings, to_email, to_name, subject, html, text)
        else:
            logger.warning("Unknown EMAIL_BACKEND '%s' — skipping", backend)
            return False
    except Exception as exc:
        logger.exception("Unexpected error in send_email to %s: %s", to_email, exc)
        return False


# ---------------------------------------------------------------------------
# Brevo (primary)
# ---------------------------------------------------------------------------

def _send_brevo(settings, to_email, to_name, subject, html, text) -> bool:
    if not settings.BREVO_API_KEY:
        logger.warning("Brevo selected but BREVO_API_KEY is empty")
        return False

    try:
        import sib_api_v3_sdk                                        # type: ignore
        from sib_api_v3_sdk.rest import ApiException                 # type: ignore
    except ImportError:
        logger.error("sib-api-v3-sdk not installed — run: pip install sib-api-v3-sdk")
        return False

    config = sib_api_v3_sdk.Configuration()
    config.api_key["api-key"] = settings.BREVO_API_KEY
    client = sib_api_v3_sdk.ApiClient(config)
    api    = sib_api_v3_sdk.TransactionalEmailsApi(client)

    mail = sib_api_v3_sdk.SendSmtpEmail(
        sender      = {"name": settings.MTA_FROM_NAME, "email": settings.MTA_FROM_EMAIL},
        reply_to    = {"email": settings.MTA_REPLY_TO},
        to          = [{"email": to_email, "name": to_name}],
        subject     = subject,
        html_content= html,
        text_content= text or _html_to_plain(html),
    )

    try:
        api.send_transac_email(mail)
        logger.info("Brevo: sent '%s' to %s", subject, to_email)
        return True
    except ApiException as exc:
        logger.error("Brevo API error sending to %s: %s", to_email, exc)
        return False


# ---------------------------------------------------------------------------
# AWS SES (alternative / fallback)
# ---------------------------------------------------------------------------

def _send_ses(settings, to_email, to_name, subject, html, text) -> bool:
    if not settings.AWS_SES_REGION or not settings.AWS_SES_FROM_EMAIL:
        logger.warning("SES selected but AWS_SES_REGION or AWS_SES_FROM_EMAIL is empty")
        return False

    try:
        import boto3                # type: ignore
        from botocore.exceptions import ClientError  # type: ignore
    except ImportError:
        logger.error("boto3 not installed — run: pip install boto3")
        return False

    client = boto3.client(
        "ses",
        region_name          = settings.AWS_SES_REGION,
        aws_access_key_id    = settings.AWS_ACCESS_KEY_ID     or None,
        aws_secret_access_key= settings.AWS_SECRET_ACCESS_KEY or None,
        # If keys are empty, boto3 falls back to IAM role / env / ~/.aws
    )

    from_addr = f"{settings.MTA_FROM_NAME} <{settings.AWS_SES_FROM_EMAIL}>"
    to_addr   = f"{to_name} <{to_email}>" if to_name else to_email

    try:
        client.send_email(
            Source          = from_addr,
            Destination     = {"ToAddresses": [to_addr]},
            ReplyToAddresses= [settings.MTA_REPLY_TO],
            Message         = {
                "Subject": {"Data": subject, "Charset": "UTF-8"},
                "Body": {
                    "Html": {"Data": html,                    "Charset": "UTF-8"},
                    "Text": {"Data": text or _html_to_plain(html), "Charset": "UTF-8"},
                },
            },
        )
        logger.info("SES: sent '%s' to %s", subject, to_email)
        return True
    except ClientError as exc:
        logger.error("SES ClientError sending to %s: %s", to_email, exc.response["Error"]["Message"])
        return False


# ---------------------------------------------------------------------------
# SMTP (existing settings, kept as fallback)
# ---------------------------------------------------------------------------

def _send_smtp(settings, to_email, to_name, subject, html, text) -> bool:
    if not settings.SMTP_HOST:
        logger.warning("SMTP selected but SMTP_HOST is empty")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"]    = f"{settings.MTA_FROM_NAME} <{settings.SMTP_FROM}>"
    msg["To"]      = f"{to_name} <{to_email}>" if to_name else to_email
    msg["Reply-To"]= settings.MTA_REPLY_TO
    msg.attach(MIMEText(text or _html_to_plain(html), "plain"))
    msg.attach(MIMEText(html, "html"))

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT) as srv:
            srv.ehlo()
            srv.starttls()
            srv.login(settings.SMTP_USER, settings.SMTP_PASS)
            srv.sendmail(settings.SMTP_FROM, to_email, msg.as_string())
        logger.info("SMTP: sent '%s' to %s", subject, to_email)
        return True
    except Exception as exc:
        logger.error("SMTP error sending to %s: %s", to_email, exc)
        return False


# ---------------------------------------------------------------------------
# Utility
# ---------------------------------------------------------------------------

def _html_to_plain(html: str) -> str:
    """Very basic HTML → plaintext for email text part."""
    import re
    text = re.sub(r"<br\s*/?>", "\n", html, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()
