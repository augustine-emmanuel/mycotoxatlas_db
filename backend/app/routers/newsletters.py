from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy.orm import Session
from datetime import datetime
from typing import List

from app.database import get_db
from app.models import Newsletter, User, UserRole
from app.security import require_roles, sanitize_content_item, sanitize_html_fragment
from app.schemas import NewsletterCreate, NewsletterUpdate, NewsletterResponse, NewsletterPublic
from app.routers.users import get_current_user
import logging, smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

logger = logging.getLogger(__name__)
router = APIRouter()

@router.get("/public", response_model=List[NewsletterPublic])
def list_public(skip: int = 0, limit: int = 10, db: Session = Depends(get_db)):
    return (
        db.query(Newsletter)
        .filter(Newsletter.is_published == True)
        .order_by(Newsletter.published_at.desc())
        .offset(skip).limit(limit).all()
    )


@router.get("/public/{nid}", response_model=NewsletterResponse)
def get_public(nid: str, db: Session = Depends(get_db)):
    n = db.query(Newsletter).filter(Newsletter.id == nid, Newsletter.is_published == True).first()
    if not n:
        raise HTTPException(status_code=404, detail="Not found")
    n.body_html = sanitize_html_fragment(n.body_html)
    return n


@router.get("/", response_model=List[NewsletterResponse])
def list_all(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    return db.query(Newsletter).order_by(Newsletter.created_at.desc()).all()


@router.post("/", response_model=NewsletterResponse)
def create(data: NewsletterCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    clean = sanitize_content_item(data.model_dump(), html_fields={"body_html"})
    n = Newsletter(
        title        = clean["title"],
        summary      = clean["summary"],
        body_html    = clean["body_html"],
        author_id    = str(current_user.id),
        is_published = clean["is_published"],
        published_at = datetime.utcnow() if clean["is_published"] else None,
    )
    db.add(n); db.commit(); db.refresh(n)
    return n


@router.patch("/{nid}", response_model=NewsletterResponse)
def update(nid: str, data: NewsletterUpdate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    n = db.query(Newsletter).filter(Newsletter.id == nid).first()
    if not n: raise HTTPException(status_code=404, detail="Not found")
    clean = sanitize_content_item(data.model_dump(exclude_unset=True), html_fields={"body_html"})
    if "title" in clean:            n.title = clean["title"]
    if "summary" in clean:          n.summary = clean["summary"]
    if "body_html" in clean:        n.body_html = clean["body_html"]
    if data.is_published is not None:
        if data.is_published and not n.is_published:
            n.published_at = datetime.utcnow()
        n.is_published = data.is_published
    n.updated_at = datetime.utcnow()
    db.commit(); db.refresh(n)
    return n


@router.delete("/{nid}")
def delete(nid: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    n = db.query(Newsletter).filter(Newsletter.id == nid).first()
    if not n: raise HTTPException(status_code=404, detail="Not found")
    db.delete(n); db.commit()
    return {"message": "Deleted"}


@router.post("/{nid}/send-email")
def send_email(nid: str, bg: BackgroundTasks, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    n = db.query(Newsletter).filter(Newsletter.id == nid).first()
    if not n: raise HTTPException(status_code=404, detail="Not found")
    if not n.is_published: raise HTTPException(status_code=400, detail="Publish before sending")
    if n.email_sent:       raise HTTPException(status_code=400, detail="Already sent")
    recipients = [
        u.email
        for u in db.query(User)
        .filter(User.is_active == True, User.is_verified == True, User.newsletter_opt_in == True)
        .all()
    ]
    if not recipients: return {"message": "No verified users to send to", "count": 0}
    bg.add_task(_send_bulk, db, nid, recipients)
    return {"message": f"Email queued for {len(recipients)} recipients", "count": len(recipients)}


def _send_bulk(db: Session, nid: str, recipients: list):
    try:
        from settings import settings
        host  = settings.SMTP_HOST
        if not host:
            logger.warning("SMTP_HOST not configured — email skipped")
            return
        n = db.query(Newsletter).filter(Newsletter.id == nid).first()
        if not n: return
        safe_body = sanitize_html_fragment(n.body_html)
        html = f"""<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
<div style="background:#09150d;padding:20px 28px"><span style="color:#7ec850;font-size:1.3rem;font-weight:700;font-family:Georgia,serif">MycoToxAtlas</span></div>
<div style="padding:28px"><h2 style="color:#09150d">{n.title}</h2>{safe_body}</div>
<div style="background:#f0f0f0;padding:14px 28px;font-size:.78rem;color:#888;text-align:center">MycoToxAtlas Pan-African Mycotoxin Surveillance</div>
</body></html>"""
        with smtplib.SMTP(host, settings.SMTP_PORT) as srv:
            srv.starttls()
            if settings.SMTP_USER: srv.login(settings.SMTP_USER, settings.SMTP_PASS)
            sent = 0
            for email in recipients:
                try:
                    msg = MIMEMultipart("alternative")
                    msg["Subject"] = f"[MycoToxAtlas] {n.title}"
                    msg["From"]    = settings.SMTP_FROM
                    msg["To"]      = email
                    msg.attach(MIMEText(html, "html"))
                    srv.sendmail(settings.SMTP_FROM, email, msg.as_string())
                    sent += 1
                except Exception as e:
                    logger.warning(f"Failed to send to {email}: {e}")
        n.email_sent    = True
        n.email_sent_at = datetime.utcnow()
        db.commit()
        logger.info(f"Newsletter emailed to {sent}/{len(recipients)}")
    except Exception as e:
        logger.error(f"Email send failed: {e}")
