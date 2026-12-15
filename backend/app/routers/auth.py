from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from jose import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session
import bcrypt
import hashlib
import json
import logging
import secrets
import smtplib
from urllib import error as urlerror
from urllib import request as urlrequest

from app.database import get_db
from app.models import User, UserRole
from app.schemas import (
    EmailTokenRequest,
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    TokenRefreshRequest,
    UserResponse,
)
from settings import settings

logger = logging.getLogger(__name__)
router = APIRouter()

VERIFICATION_TTL_HOURS = 48
PASSWORD_RESET_TTL_HOURS = 2


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode(), hashed.encode())


def create_access_token(user_id: str) -> str:
    expire = datetime.utcnow() + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    return jwt.encode({"sub": user_id, "exp": expire}, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def digest_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def build_frontend_url(path: str) -> str:
    base = (settings.FRONTEND_BASE_URL or "http://localhost:8000").rstrip("/")
    return f"{base}/{path.lstrip('/')}"


def _send_html_email(subject: str, recipient: str, html: str):
    host = settings.SMTP_HOST
    if not host:
        logger.warning("SMTP_HOST not configured; email delivery skipped for %s", recipient)
        return
    with smtplib.SMTP(host, settings.SMTP_PORT) as server:
        server.starttls()
        if settings.SMTP_USER:
            server.login(settings.SMTP_USER, settings.SMTP_PASS)
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM
        msg["To"] = recipient
        msg.attach(MIMEText(html, "html"))
        server.sendmail(settings.SMTP_FROM, recipient, msg.as_string())


def sync_brevo_contact(user: User):
    if not (settings.BREVO_API_KEY and settings.BREVO_LIST_ID and user.newsletter_opt_in):
        return
    payload = {
        "email": user.email,
        "attributes": {
            "FULLNAME": user.full_name,
            "INSTITUTION": user.institution or "",
            "ORCID": user.orcid_id or "",
        },
        "listIds": [settings.BREVO_LIST_ID],
        "updateEnabled": True,
    }
    req = urlrequest.Request(
        "https://api.brevo.com/v3/contacts",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "accept": "application/json",
            "content-type": "application/json",
            "api-key": settings.BREVO_API_KEY,
        },
        method="POST",
    )
    try:
        with urlrequest.urlopen(req, timeout=10):
            logger.info("Brevo contact synced for %s", user.email)
    except urlerror.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="ignore")
        logger.warning("Brevo sync failed for %s: %s %s", user.email, exc.code, detail)
    except Exception as exc:
        logger.warning("Brevo sync failed for %s: %s", user.email, exc)


def _verification_email_html(user: User, token: str) -> str:
    verify_url = build_frontend_url(f"verify.html?token={token}")
    return f"""<!DOCTYPE html>
<html>
  <body style="margin:0;background:#f4f6f1;font-family:Arial,sans-serif;color:#112016">
    <div style="max-width:640px;margin:0 auto;padding:32px 20px">
      <div style="background:#0b150f;padding:18px 24px;border-radius:18px 18px 0 0">
        <span style="color:#9bd46f;font-size:1.35rem;font-weight:700">MycoToxAtlas</span>
      </div>
      <div style="background:#ffffff;padding:32px 24px;border:1px solid #dbe4d6;border-top:none;border-radius:0 0 18px 18px">
        <h1 style="margin:0 0 12px;font-size:1.6rem;color:#112016">Confirm your email address</h1>
        <p style="margin:0 0 16px;line-height:1.6">Hi {user.full_name}, thanks for registering for MycoToxAtlas. Please confirm your email before signing in.</p>
        <p style="margin:0 0 24px;line-height:1.6">This verification link expires in {VERIFICATION_TTL_HOURS} hours.</p>
        <a href="{verify_url}" style="display:inline-block;background:#74b63d;color:#0b150f;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">Confirm email</a>
        <p style="margin:24px 0 0;line-height:1.6;color:#475648">If the button does not open, copy and paste this link into your browser:<br><a href="{verify_url}">{verify_url}</a></p>
      </div>
    </div>
  </body>
</html>"""


def _password_reset_email_html(user: User, token: str) -> str:
    reset_url = build_frontend_url(f"reset-password.html?token={token}")
    return f"""<!DOCTYPE html>
<html>
  <body style="margin:0;background:#f4f6f1;font-family:Arial,sans-serif;color:#112016">
    <div style="max-width:640px;margin:0 auto;padding:32px 20px">
      <div style="background:#0b150f;padding:18px 24px;border-radius:18px 18px 0 0">
        <span style="color:#9bd46f;font-size:1.35rem;font-weight:700">MycoToxAtlas</span>
      </div>
      <div style="background:#ffffff;padding:32px 24px;border:1px solid #dbe4d6;border-top:none;border-radius:0 0 18px 18px">
        <h1 style="margin:0 0 12px;font-size:1.6rem;color:#112016">Reset your password</h1>
        <p style="margin:0 0 16px;line-height:1.6">A password reset was requested for your MycoToxAtlas account.</p>
        <p style="margin:0 0 24px;line-height:1.6">This reset link expires in {PASSWORD_RESET_TTL_HOURS} hours.</p>
        <a href="{reset_url}" style="display:inline-block;background:#74b63d;color:#0b150f;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">Create a new password</a>
        <p style="margin:24px 0 0;line-height:1.6;color:#475648">If you did not request this, you can ignore this email.<br><a href="{reset_url}">{reset_url}</a></p>
      </div>
    </div>
  </body>
</html>"""


def send_verification_email(user: User, token: str):
    _send_html_email(
        subject="[MycoToxAtlas] Confirm your email",
        recipient=user.email,
        html=_verification_email_html(user, token),
    )


def send_password_reset_email(user: User, token: str):
    _send_html_email(
        subject="[MycoToxAtlas] Reset your password",
        recipient=user.email,
        html=_password_reset_email_html(user, token),
    )


def create_email_token(hours_valid: int) -> tuple[str, str, datetime]:
    token = secrets.token_urlsafe(32)
    digest = digest_token(token)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=hours_valid)
    return token, digest, expires_at


@router.post("/register")
def register(
    data: RegisterRequest,
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
):
    if data.password != data.password_confirm:
        raise HTTPException(status_code=400, detail="Passwords do not match")
    if not data.accept_terms:
        raise HTTPException(status_code=400, detail="You must accept the terms and conditions")
    if db.query(User).filter(User.email == data.email).first():
        raise HTTPException(status_code=400, detail="Email already registered, please sign in")

    raw_token, token_hash, _ = create_email_token(VERIFICATION_TTL_HOURS)
    now = datetime.now(timezone.utc)
    user = User(
        email=data.email,
        password_hash=hash_password(data.password),
        full_name=data.full_name,
        institution=data.institution,
        country_id=data.country_id,
        orcid_id=data.orcid_id,
        role=UserRole.researcher,
        is_active=True,
        is_verified=False,
        newsletter_opt_in=data.newsletter_opt_in,
        show_on_leaderboard=data.show_on_leaderboard,
        accepted_terms_at=now,
        verification_token_hash=token_hash,
        verification_sent_at=now,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    bg.add_task(send_verification_email, user, raw_token)
    if user.newsletter_opt_in:
        bg.add_task(sync_brevo_contact, user)
    logger.info("Register: %s", user.email)
    return {
        "message": "Account created. Please confirm your email before signing in.",
        "email": user.email,
        "user": UserResponse.model_validate(user),
    }


@router.post("/resend-verification")
def resend_verification(
    data: ResendVerificationRequest,
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.email == data.email).first()
    if not user or not user.is_active or user.is_verified:
        return {"message": "If an eligible account exists, a confirmation email has been sent."}
    raw_token, token_hash, _ = create_email_token(VERIFICATION_TTL_HOURS)
    user.verification_token_hash = token_hash
    user.verification_sent_at = datetime.now(timezone.utc)
    user.updated_at = datetime.now(timezone.utc)
    db.commit()
    bg.add_task(send_verification_email, user, raw_token)
    return {"message": "If an eligible account exists, a confirmation email has been sent."}


@router.post("/verify-email")
def verify_email(data: EmailTokenRequest, db: Session = Depends(get_db)):
    token_hash = digest_token(data.token)
    user = db.query(User).filter(User.verification_token_hash == token_hash).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=400, detail="This confirmation link is invalid or has already been used")
    sent_at = user.verification_sent_at
    if sent_at and sent_at.tzinfo is None:
        sent_at = sent_at.replace(tzinfo=timezone.utc)
    if sent_at and sent_at < datetime.now(timezone.utc) - timedelta(hours=VERIFICATION_TTL_HOURS):
        raise HTTPException(status_code=400, detail="This confirmation link has expired")
    user.is_verified = True
    user.verified_at = datetime.now(timezone.utc)
    user.verification_token_hash = None
    user.verification_sent_at = None
    user.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": "Your email has been confirmed. You can sign in now."}


@router.post("/login")
def login(data: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == data.email).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is deactivated")
    if not user.is_verified:
        raise HTTPException(status_code=403, detail="Please confirm your email before signing in")
    user.last_login_at = datetime.utcnow()
    db.commit()
    token = create_access_token(str(user.id))
    logger.info("Login successful") 
    return {"access_token": token, "token_type": "bearer", "user": UserResponse.model_validate(user)}


@router.post("/forgot-password")
def forgot_password(
    data: ForgotPasswordRequest,
    bg: BackgroundTasks,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.email == data.email).first()
    if user and user.is_active:
        raw_token, token_hash, expires_at = create_email_token(PASSWORD_RESET_TTL_HOURS)
        user.password_reset_token_hash = token_hash
        user.password_reset_sent_at = datetime.now(timezone.utc)
        user.password_reset_expires_at = expires_at
        user.updated_at = datetime.now(timezone.utc)
        db.commit()
        bg.add_task(send_password_reset_email, user, raw_token)
    return {"message": "If that email exists, a password reset link has been sent."}


@router.post("/reset-password")
def reset_password(data: ResetPasswordRequest, db: Session = Depends(get_db)):
    if data.password != data.password_confirm:
        raise HTTPException(status_code=400, detail="Passwords do not match")
    token_hash = digest_token(data.token)
    user = db.query(User).filter(User.password_reset_token_hash == token_hash).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=400, detail="This password reset link is invalid")
    expires_at = user.password_reset_expires_at
    if expires_at and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if not expires_at or expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="This password reset link has expired")
    user.password_hash = hash_password(data.password)
    user.password_reset_token_hash = None
    user.password_reset_sent_at = None
    user.password_reset_expires_at = None
    user.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"message": "Your password has been updated. You can sign in now."}


@router.post("/logout")
def logout():
    return {"message": "Logged out - delete token client-side"}


@router.post("/refresh")
def refresh(data: TokenRefreshRequest, db: Session = Depends(get_db)):
    token = data.token
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id = payload.get("sub")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found")
    new_token = create_access_token(str(user.id))
    return {"access_token": new_token, "token_type": "bearer", "user": UserResponse.model_validate(user)}
