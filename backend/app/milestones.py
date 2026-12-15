"""
MycoToxAtlas — Milestone celebration service
─────────────────────────────────────────────
Detects newly achieved milestones, persists them, and dispatches
in-app signals + queues email notifications.

Call sites (all in routers/studies.py):
  • after submit  → check_milestones_after_submission(user, db)
  • after approve → check_milestones_after_approval(user, study, db)
  • after review  → check_milestones_after_review(user, db)

Each function returns List[AchievedMilestone] so the router can
embed them in the API response for the frontend popup.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

from sqlalchemy import func
from sqlalchemy.orm import Session
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.models import Study, StudyReview, RecordStatus, QualityTier

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Threshold definitions
# ---------------------------------------------------------------------------

STUDY_APPROVED_THRESHOLDS  = [1, 3, 5, 10, 15, 20, 50, 100]
STUDY_SUBMITTED_THRESHOLDS = [1, 5, 10]
SAMPLE_THRESHOLDS          = [100, 500, 1_000, 5_000, 10_000]
REVIEW_THRESHOLDS          = [1, 10, 25, 50, 100]


# ---------------------------------------------------------------------------
# Data classes
# ---------------------------------------------------------------------------

@dataclass
class AchievedMilestone:
    """Returned to the router to embed in the API response."""
    milestone_type:  str
    milestone_value: int
    share_text:      str
    share_url:       str
    email_queued:    bool = False


# ---------------------------------------------------------------------------
# Share text templates
# ---------------------------------------------------------------------------

_SITE_URL   = "https://mycotoxatlas.org"
_EXPLORE    = f"{_SITE_URL}/explore.html"
_HANDLE     = "@MycoToxAtlas"

def _share_text(milestone_type: str, value: int, user_name: str, study_title: str = "") -> str:
    name = user_name.split()[0] if user_name else "I"
    t = milestone_type

    if t == "study_submitted" and value == 1:
        return (
            f"Just submitted my first mycotoxin study to {_HANDLE}! "
            f"Contributing to Pan-African food safety evidence. "
            f"Explore the data: {_EXPLORE} #FoodSafety #OpenData #AfricanScience"
        )
    if t == "study_approved" and value == 1:
        return (
            f"My study has been peer-reviewed and approved on {_HANDLE}! "
            f"\"{study_title[:60]}{'…' if len(study_title)>60 else ''}\" is now publicly available. "
            f"Explore: {_EXPLORE} #MycotoxinResearch #FoodSafety"
        )
    if t == "study_gold":
        return (
            f"My study just achieved Gold-tier quality on {_HANDLE} — scoring 90+ on the structured review checklist. "
            f"Explore verified data: {_EXPLORE} #OpenScience #FoodSafety #AfricanResearch"
        )
    if t == "study_high_quality":
        return (
            f"My study reached High Quality tier on {_HANDLE}. "
            f"Proud to contribute rigorous mycotoxin data to the Pan-African Atlas. "
            f"{_EXPLORE} #FoodSafety #OpenData"
        )
    if t == "studies_count":
        return (
            f"{value} studies contributed to {_HANDLE}! "
            f"Building the Pan-African mycotoxin evidence base one dataset at a time. "
            f"{_EXPLORE} #MycotoxinResearch #OpenData #AfricanScience"
        )
    if t == "samples_contributed":
        n = f"{value:,}"
        return (
            f"{n} samples now in the Pan-African Atlas through my contributions to {_HANDLE}. "
            f"Every data point matters for food safety across Africa. "
            f"{_EXPLORE} #FoodSafety #OpenScience"
        )
    if t == "reviews_completed":
        return (
            f"Just completed my {value}{'st' if value==1 else 'th'} peer review on {_HANDLE}. "
            f"Helping maintain data quality in the Pan-African mycotoxin Atlas. "
            f"{_EXPLORE} #PeerReview #FoodSafety #AfricanScience"
        )
    return (
        f"Contributing to open mycotoxin surveillance in Africa with {_HANDLE}. "
        f"Explore the data: {_EXPLORE} #FoodSafety #OpenData"
    )


# ---------------------------------------------------------------------------
# Core detection logic
# ---------------------------------------------------------------------------

def _already_achieved(db: Session, user_id: str, milestone_type: str, value: int) -> bool:
    from app.models import UserMilestone
    return db.query(UserMilestone).filter(
        UserMilestone.user_id        == user_id,
        UserMilestone.milestone_type == milestone_type,
        UserMilestone.milestone_value== value,
    ).first() is not None


def _record_milestone(
    db:             Session,
    user_id:        str,
    milestone_type: str,
    value:          int,
    study_id:       Optional[str] = None,
) -> bool:
    """Insert milestone row. Returns False if already exists (race-safe via unique constraint)."""
    from app.models import UserMilestone
    try:
        stmt = pg_insert(UserMilestone).values(
            id              = str(uuid4()),
            user_id         = user_id,
            milestone_type  = milestone_type,
            milestone_value = value,
            study_id        = study_id,
            achieved_at     = datetime.now(timezone.utc),
            notified_inapp  = True,   # will be shown via API response
            notified_email  = False,
        ).on_conflict_do_nothing(
            constraint="uq_user_milestone"
        )
        result = db.execute(stmt)
        db.flush()
        return (result.rowcount or 0) > 0
    except Exception as exc:
        logger.warning("Could not record milestone %s/%s for %s: %s", milestone_type, value, user_id, exc)
        return False


def _check_thresholds(
    db:             Session,
    user_id:        str,
    milestone_type: str,
    current_count:  int,
    thresholds:     list[int],
    study_id:       Optional[str],
    user_name:      str,
    study_title:    str = "",
) -> list[AchievedMilestone]:
    achieved = []
    for threshold in thresholds:
        if current_count >= threshold:
            inserted = _record_milestone(db, user_id, milestone_type, threshold, study_id)
            if inserted:
                share_text = _share_text(milestone_type, threshold, user_name, study_title)
                achieved.append(AchievedMilestone(
                    milestone_type  = milestone_type,
                    milestone_value = threshold,
                    share_text      = share_text,
                    share_url       = _EXPLORE,
                ))
    return achieved


# ---------------------------------------------------------------------------
# Public entry points (called from routers)
# ---------------------------------------------------------------------------

def check_milestones_after_submission(
    db:      Session,
    user_id: str,
    user_name: str,
) -> list[AchievedMilestone]:
    """Call immediately after a study transitions to 'pending'."""
    from app.models import Study, RecordStatus
    count = db.query(func.count(Study.id)).filter(
        Study.submitted_by == user_id,
    ).scalar() or 0

    return _check_thresholds(
        db, user_id, "study_submitted", count,
        STUDY_SUBMITTED_THRESHOLDS, None, user_name,
    )


def check_milestones_after_approval(
    db:         Session,
    user_id:    str,
    user_name:  str,
    study:      Study,
) -> list[AchievedMilestone]:
    """
    Call after a study reaches 'approved' status (both auto and override).
    study — the newly approved Study ORM object (already committed).
    """
    from app.models import Sample

    achieved: list[AchievedMilestone] = []
    study_id    = str(study.id)
    study_title = study.title or ""

    # ── 1. First approval ───────────────────────────────────────────────────
    inserted = _record_milestone(db, user_id, "study_approved", 1, study_id)
    if inserted:
        achieved.append(AchievedMilestone(
            milestone_type  = "study_approved",
            milestone_value = 1,
            share_text      = _share_text("study_approved", 1, user_name, study_title),
            share_url       = _EXPLORE,
        ))

    # ── 2. Count thresholds (3, 5, 10 …) ────────────────────────────────────
    approved_count = db.query(func.count(Study.id)).filter(
        Study.submitted_by == user_id,
        Study.status       == RecordStatus.approved,
    ).scalar() or 0

    achieved += _check_thresholds(
        db, user_id, "studies_count", approved_count,
        STUDY_APPROVED_THRESHOLDS, study_id, user_name, study_title,
    )

    # ── 3. Quality tier milestones ───────────────────────────────────────────
    if study.quality_tier == QualityTier.gold:
        ins = _record_milestone(db, user_id, "study_gold", 1, study_id)
        if ins:
            achieved.append(AchievedMilestone(
                milestone_type  = "study_gold",
                milestone_value = 1,
                share_text      = _share_text("study_gold", 1, user_name, study_title),
                share_url       = _EXPLORE,
            ))
    elif study.quality_tier == QualityTier.high_quality:
        ins = _record_milestone(db, user_id, "study_high_quality", 1, study_id)
        if ins:
            achieved.append(AchievedMilestone(
                milestone_type  = "study_high_quality",
                milestone_value = 1,
                share_text      = _share_text("study_high_quality", 1, user_name, study_title),
                share_url       = _EXPLORE,
            ))

    # ── 4. Sample count thresholds ───────────────────────────────────────────
    sample_count = (
        db.query(func.count(Sample.id))
        .join(Study, Study.id == Sample.study_id)
        .filter(
            Study.submitted_by == user_id,
            Study.status       == RecordStatus.approved,
        )
        .scalar() or 0
    )

    achieved += _check_thresholds(
        db, user_id, "samples_contributed", sample_count,
        SAMPLE_THRESHOLDS, study_id, user_name,
    )

    # ── 5. Queue approval email (always, for every approved study) ───────────
    _queue_approval_email(db, user_id, user_name, study, approved_count)

    # ── 6. Queue milestone share emails (24h delay handled by email task) ────
    for m in achieved:
        if m.milestone_type not in ("study_approved",):  # approval email already covers first
            _queue_milestone_email(db, user_id, m)

    return achieved


def check_milestones_after_review(
    db:        Session,
    user_id:   str,
    user_name: str,
) -> list[AchievedMilestone]:
    """Call after a reviewer submits a scored checklist."""
    from app.models import StudyReview
    count = db.query(func.count(StudyReview.id)).filter(
        StudyReview.reviewer_id == user_id,
    ).scalar() or 0

    return _check_thresholds(
        db, user_id, "reviews_completed", count,
        REVIEW_THRESHOLDS, None, user_name,
    )


# ---------------------------------------------------------------------------
# Email dispatch helpers
# ---------------------------------------------------------------------------

def _queue_approval_email(
    db:             Session,
    user_id:        str,
    user_name:      str,
    study:          Study,
    approved_count: int,
) -> None:
    """Send the immediate approval notification + share nudge."""
    from app.models import User
    from app.email_service import send_email

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.email:
        return

    share_text = _share_text("study_approved", 1, user_name, study.title or "")
    msa = study.msa_number or ""

    html = _approval_email_html(
        user_name     = user.full_name or user_name,
        study_title   = study.title or "Untitled study",
        msa_number    = msa,
        approved_count= approved_count,
        share_text    = share_text,
        explore_url   = _EXPLORE,
        study_url     = f"{_SITE_URL}/study-detail.html?msa={msa}" if msa else _EXPLORE,
    )

    sent = send_email(
        to_email = user.email,
        to_name  = user.full_name or user_name,
        subject  = f"🎉 Your study is live on MycoToxAtlas — {study.title[:50] if study.title else 'Study approved'}",
        html     = html,
    )

    if sent:
        # Mark all study_approved milestones for this user as email-notified
        from app.models import UserMilestone
        db.query(UserMilestone).filter(
            UserMilestone.user_id        == user_id,
            UserMilestone.milestone_type == "study_approved",
            UserMilestone.notified_email == False,
        ).update({"notified_email": True, "email_sent_at": datetime.now(timezone.utc)})


def _queue_milestone_email(
    db:      Session,
    user_id: str,
    m:       AchievedMilestone,
) -> None:
    """Send a milestone share-nudge email."""
    from app.models import User, UserMilestone
    from app.email_service import send_email

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.email:
        return

    html = _milestone_email_html(
        user_name      = user.full_name or user_id,
        milestone_type = m.milestone_type,
        milestone_value= m.milestone_value,
        share_text     = m.share_text,
        explore_url    = _EXPLORE,
    )

    subject_map = {
        "studies_count":      f"🏆 {m.milestone_value} approved studies on MycoToxAtlas!",
        "study_gold":         "⭐ Your study achieved Gold tier — share it!",
        "study_high_quality": "Your study reached High Quality tier on MycoToxAtlas",
        "samples_contributed":f"🔬 {m.milestone_value:,} samples contributed to the Atlas!",
        "reviews_completed":  f"Thanks for {m.milestone_value} reviews on MycoToxAtlas",
    }
    subject = subject_map.get(m.milestone_type, "A new milestone on MycoToxAtlas 🎉")

    sent = send_email(
        to_email = user.email,
        to_name  = user.full_name or "",
        subject  = subject,
        html     = html,
    )

    if sent:
        db.query(UserMilestone).filter(
            UserMilestone.user_id        == user_id,
            UserMilestone.milestone_type == m.milestone_type,
            UserMilestone.milestone_value== m.milestone_value,
            UserMilestone.notified_email == False,
        ).update({"notified_email": True, "email_sent_at": datetime.now(timezone.utc)})


# ---------------------------------------------------------------------------
# Email HTML templates
# ---------------------------------------------------------------------------

def _base_email(title: str, content: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
</head>
<body style="margin:0;padding:0;background:#09150d;font-family:system-ui,-apple-system,sans-serif;color:#dff0e2">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#09150d;padding:40px 0">
  <tr><td align="center">
    <table width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%">

      <!-- Header -->
      <tr><td style="background:#1a3d22;border-radius:10px 10px 0 0;padding:24px 32px;border-bottom:1px solid rgba(126,200,80,0.14)">
        <span style="font-family:Georgia,serif;font-size:1.25rem;font-weight:700;color:#c8e8cc;letter-spacing:-0.02em">
          Myco<span style="color:#7ec850">Tox</span>Atlas
        </span>
      </td></tr>

      <!-- Body -->
      <tr><td style="background:#0f2016;border-radius:0 0 10px 10px;padding:32px;border:1px solid rgba(126,200,80,0.10);border-top:none">
        {content}

        <!-- Footer -->
        <div style="margin-top:32px;padding-top:20px;border-top:1px solid rgba(126,200,80,0.10);font-size:12px;color:#4d7a58;text-align:center">
          You are receiving this because you have an account on MycoToxAtlas.<br>
          <a href="{_SITE_URL}" style="color:#7ec850;text-decoration:none">mycotoxatlas.org</a>
          &nbsp;·&nbsp;
          <a href="mailto:info@mycotoxatlas.org" style="color:#7ec850;text-decoration:none">info@mycotoxatlas.org</a>
        </div>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>"""


def _share_buttons(share_text: str, explore_url: str) -> str:
    import urllib.parse
    encoded_text = urllib.parse.quote(share_text)
    encoded_url  = urllib.parse.quote(explore_url)
    x_url   = f"https://x.com/intent/tweet?text={encoded_text}"
    li_url  = f"https://www.linkedin.com/sharing/share-offsite/?url={encoded_url}"
    wa_url  = f"https://wa.me/?text={encoded_text}"
    return f"""
    <table cellpadding="0" cellspacing="0" style="margin-top:20px">
      <tr>
        <td style="padding-right:8px">
          <a href="{x_url}" target="_blank"
             style="display:inline-block;background:#000;color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-size:13px;font-weight:600">
            Share on X
          </a>
        </td>
        <td style="padding-right:8px">
          <a href="{li_url}" target="_blank"
             style="display:inline-block;background:#0077b5;color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-size:13px;font-weight:600">
            Share on LinkedIn
          </a>
        </td>
        <td>
          <a href="{wa_url}" target="_blank"
             style="display:inline-block;background:#25d366;color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-size:13px;font-weight:600">
            Share on WhatsApp
          </a>
        </td>
      </tr>
    </table>
    <div style="margin-top:14px;padding:12px 14px;background:#152b1c;border:1px solid rgba(126,200,80,0.12);border-radius:6px;font-size:12px;color:#7aaa85;line-height:1.5">
      <strong style="display:block;margin-bottom:4px;color:#dff0e2">Suggested post:</strong>
      {share_text}
    </div>"""


def _approval_email_html(
    user_name, study_title, msa_number, approved_count,
    share_text, explore_url, study_url,
) -> str:
    ordinal = {1:"first",3:"third",5:"fifth",10:"tenth",15:"fifteenth",20:"twentieth"}.get(approved_count, f"{approved_count}th")
    count_line = (
        f"This is your <strong>{ordinal} approved study</strong> on the platform."
        if approved_count > 1 else
        "This is your <strong>first approved study</strong> on the platform — welcome to the Atlas!"
    )
    msa_line = f'<p style="margin:0 0 8px;font-size:13px;color:#7aaa85">MSA Number: <span style="font-family:monospace;color:#7ec850">{msa_number}</span></p>' if msa_number else ""
    content = f"""
    <h2 style="margin:0 0 6px;font-size:1.3rem;font-weight:700;color:#dff0e2">Your study is now live 🎉</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#7aaa85">Hi {user_name},</p>

    <div style="background:#152b1c;border:1px solid rgba(126,200,80,0.14);border-left:3px solid #7ec850;border-radius:6px;padding:16px 20px;margin-bottom:20px">
      <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#dff0e2">{study_title}</p>
      {msa_line}
      <p style="margin:0;font-size:13px;color:#7aaa85">{count_line}</p>
    </div>

    <p style="margin:0 0 8px;font-size:14px;color:#dff0e2">Your data is now publicly available in the Pan-African mycotoxin Atlas. Consider sharing this milestone with your network — every share helps grow awareness of open food safety science in Africa.</p>

    <a href="{study_url}" target="_blank"
       style="display:inline-block;background:#7ec850;color:#071009;text-decoration:none;padding:10px 22px;border-radius:6px;font-size:14px;font-weight:700;margin-bottom:4px">
      View your study →
    </a>

    <h3 style="margin:24px 0 8px;font-size:14px;font-weight:600;color:#dff0e2">Share this milestone</h3>
    <p style="margin:0 0 4px;font-size:13px;color:#7aaa85">Tag us and we'll amplify your post.</p>
    {_share_buttons(share_text, explore_url)}
    """
    return _base_email("Your study is live on MycoToxAtlas", content)


def _milestone_email_html(
    user_name, milestone_type, milestone_value, share_text, explore_url,
) -> str:
    headline_map = {
        "studies_count":      f"🏆 {milestone_value} approved studies — remarkable!",
        "study_gold":         "⭐ Gold tier achieved",
        "study_high_quality": "High Quality tier achieved",
        "samples_contributed":f"🔬 {milestone_value:,} samples in the Atlas",
        "reviews_completed":  f"✓ {milestone_value} peer reviews completed",
    }
    headline = headline_map.get(milestone_type, "A new milestone!")
    content = f"""
    <h2 style="margin:0 0 16px;font-size:1.2rem;font-weight:700;color:#dff0e2">{headline}</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#7aaa85">
      Hi {user_name}, you've reached a new milestone on MycoToxAtlas. Thank you for contributing to open mycotoxin surveillance across Africa.
    </p>
    <h3 style="margin:0 0 8px;font-size:14px;font-weight:600;color:#dff0e2">Share this milestone</h3>
    <p style="margin:0 0 4px;font-size:13px;color:#7aaa85">Tag {handle} and we'll amplify your post across our channels.</p>
    {_share_buttons(share_text, explore_url)}
    <div style="margin-top:24px">
      <a href="{explore_url}" target="_blank"
         style="display:inline-block;background:#7ec850;color:#071009;text-decoration:none;padding:10px 22px;border-radius:6px;font-size:14px;font-weight:700">
        Explore the Atlas →
      </a>
    </div>
    """.replace("{handle}", "@MycoToxAtlas")
    return _base_email(headline, content)
