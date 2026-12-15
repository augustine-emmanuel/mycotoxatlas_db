import os, secrets, httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session
from datetime import datetime, timezone
from app.database import get_db
from app.models import User
from app.routers.auth import create_access_token   # your existing JWT helper

router = APIRouter(prefix="/auth/orcid", tags=["orcid"])

from settings import settings

CLIENT_ID     = settings.ORCID_CLIENT_ID
CLIENT_SECRET = settings.ORCID_CLIENT_SECRET
REDIRECT_URI  = settings.ORCID_REDIRECT_URI
FRONTEND_URL  = settings.FRONTEND_BASE_URL

# Pick base URLs based on sandbox flag
ORCID_AUTH_URL  = "https://sandbox.orcid.org/oauth/authorize" if settings.ORCID_SANDBOX else "https://orcid.org/oauth/authorize"
ORCID_TOKEN_URL = "https://sandbox.orcid.org/oauth/token"     if settings.ORCID_SANDBOX else "https://orcid.org/oauth/token"
ORCID_API_URL   = "https://api.sandbox.orcid.org/v3.0"        if settings.ORCID_SANDBOX else "https://pub.orcid.org/v3.0"


@router.get("/login")
def orcid_login():
    """Redirect the browser to ORCID's login page."""
    params = (
        f"?client_id={CLIENT_ID}"
        f"&response_type=code"
        f"&scope=/authenticate"
        f"&redirect_uri={REDIRECT_URI}"
    )
    return RedirectResponse(ORCID_AUTH_URL + params)


@router.get("/callback")
async def orcid_callback(code: str, db: Session = Depends(get_db)):
    """
    ORCID redirects here after the user approves.
    Exchange the code for a token, find or create the user,
    issue our JWT, redirect to the frontend.
    """

    # ── Step 1: Exchange code for ORCID access token ──────────
    async with httpx.AsyncClient() as client:
        token_resp = await client.post(
            ORCID_TOKEN_URL,
            data={
                "client_id":     CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "grant_type":    "authorization_code",
                "code":          code,
                "redirect_uri":  REDIRECT_URI,
            },
            headers={"Accept": "application/json"},
        )

    if token_resp.status_code != 200:
        return RedirectResponse(
            f"{FRONTEND_URL}/login.html?error=orcid_token_failed"
        )

    token_data   = token_resp.json()
    orcid_id     = token_data.get("orcid")          # e.g. 0000-0002-1234-5678
    orcid_name   = token_data.get("name")            # display name from ORCID
    access_token = token_data.get("access_token")

    if not orcid_id:
        return RedirectResponse(
            f"{FRONTEND_URL}/login.html?error=orcid_no_id"
        )

    # ── Step 2: Fetch email from ORCID public record ───────────
    orcid_email = None
    async with httpx.AsyncClient() as client:
        record_resp = await client.get(
            f"{ORCID_API_URL}/{orcid_id}/email",
            headers={
                "Accept":        "application/json",
                "Authorization": f"Bearer {access_token}",
            },
        )
    if record_resp.status_code == 200:
        emails = record_resp.json().get("email", [])
        # Prefer primary + verified email
        for e in emails:
            if e.get("primary") and e.get("verified"):
                orcid_email = e.get("email")
                break
        if not orcid_email and emails:
            orcid_email = emails[0].get("email")

    now = datetime.now(timezone.utc)

    # ── Step 3: Find or create user ────────────────────────────

    # Case A: existing user matched by ORCID iD (returning ORCID user)
    user = db.query(User).filter(User.orcid_id == orcid_id).first()

    if not user and orcid_email:
        # Case B: existing email/password user — link their ORCID
        user = db.query(User).filter(User.email == orcid_email).first()

    if user:
        # Update ORCID fields on every login
        user.orcid_id           = orcid_id
        user.orcid_access_token = access_token
        user.orcid_linked_at    = now
        user.last_login_at      = now
        db.commit()

    else:
        # Case C: brand new user via ORCID
        # Create the user either way — ORCID identity is sufficient proof.
        # If no email is available we create the account without one and
        # prompt the user to supply it after login (no verification gate).
        user = User(
            email               = orcid_email,          # may be None
            full_name           = orcid_name or (orcid_email.split("@")[0] if orcid_email else orcid_id),
            password_hash       = None,                  # ORCID-only — no password
            orcid_id            = orcid_id,
            orcid_access_token  = access_token,
            orcid_linked_at     = now,
            is_verified         = True,                  # ORCID already verified identity
            verified_at         = now,
            is_active           = True,
            last_login_at       = now,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    if not user.is_active:
        return RedirectResponse(
            f"{FRONTEND_URL}/login.html?error=account_disabled"
        )

    # ── Step 4: Issue JWT ───────────────────────────────────────
    jwt = create_access_token({"sub": str(user.id), "role": user.role.value})

    # ── Step 5: Redirect ────────────────────────────────────────
    # If the user still has no email (private ORCID profile, new account),
    # send them to the login page with the token so the frontend can show
    # a lightweight email-collection prompt before proceeding to the dashboard.
    # The user is already authenticated — email is purely for records.
    if not user.email:
        from urllib.parse import quote
        safe_name = quote(orcid_name or "", safe="")
        return RedirectResponse(
            f"{FRONTEND_URL}/login.html"
            f"?error=orcid_needs_email"
            f"&orcid_token={jwt}"
            f"&orcid_name={safe_name}"
        )

    # Happy path — pass token via URL fragment (never lands in server logs)
    return RedirectResponse(
        f"{FRONTEND_URL}/auth-callback.html#token={jwt}"
    )


# ── /auth/orcid/set-email ──────────────────────────────────────
# Called by the frontend after the user supplies their email on the
# post-ORCID prompt. Requires the JWT issued in the callback above.
from fastapi import Request
from pydantic import BaseModel, EmailStr
from app.routers.users import get_current_user   # your existing JWT dependency

class SetEmailPayload(BaseModel):
    email: EmailStr

@router.post("/set-email")
async def orcid_set_email(
    payload: SetEmailPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Store the email a user provides after ORCID auth with no public email."""
    # Guard: don't overwrite an existing email
    if current_user.email:
        raise HTTPException(status_code=400, detail="Email already set.")
    # Guard: uniqueness
    conflict = db.query(User).filter(User.email == payload.email).first()
    if conflict:
        raise HTTPException(status_code=409, detail="That email is already associated with another account.")
    current_user.email = payload.email
    db.commit()
    return {"ok": True}