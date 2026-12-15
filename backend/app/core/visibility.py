from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import and_, or_

from app.models import RecordStatus, Study, UserRole


def study_visibility_clause(current_user=None):
    now = datetime.now(timezone.utc)
    base = and_(
        Study.status == RecordStatus.approved,
        or_(
            Study.is_embargoed.is_(False),
            Study.embargo_until.isnot(None) & (Study.embargo_until <= now),
        ),
    )
    if current_user is None:
        return base
    role = getattr(current_user, "role", None)
    if role in [UserRole.admin, UserRole.superadmin]:
        return Study.status != None  # noqa: E711
    return or_(base, Study.submitted_by == str(getattr(current_user, "id", "")))

