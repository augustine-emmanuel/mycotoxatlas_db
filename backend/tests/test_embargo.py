from __future__ import annotations

import unittest
from datetime import datetime, timedelta, timezone

from app.models import RecordStatus, Study, UserRole


class _User:
    def __init__(self, user_id: str, role: UserRole) -> None:
        self.id = user_id
        self.role = role


class EmbargoVisibilityTests(unittest.TestCase):
    def test_public_study_is_visible(self) -> None:
        study = Study(status=RecordStatus.approved, is_embargoed=False)
        self.assertTrue(study.is_publicly_visible(None))

    def test_active_embargo_hides_public(self) -> None:
        study = Study(
            status=RecordStatus.approved,
            is_embargoed=True,
            embargo_until=datetime.now(timezone.utc) + timedelta(days=1),
            submitted_by="owner-1",
        )
        self.assertFalse(study.is_publicly_visible(None))

    def test_owner_can_view_embargoed_study(self) -> None:
        study = Study(
            status=RecordStatus.approved,
            is_embargoed=True,
            embargo_until=datetime.now(timezone.utc) + timedelta(days=1),
            submitted_by="owner-1",
        )
        self.assertTrue(study.is_publicly_visible(_User("owner-1", UserRole.researcher)))

    def test_admin_can_view_embargoed_study(self) -> None:
        study = Study(
            status=RecordStatus.approved,
            is_embargoed=True,
            embargo_until=datetime.now(timezone.utc) + timedelta(days=1),
            submitted_by="owner-1",
        )
        self.assertTrue(study.is_publicly_visible(_User("admin-1", UserRole.admin)))

    def test_expired_embargo_releases_automatically(self) -> None:
        study = Study(
            status=RecordStatus.approved,
            is_embargoed=True,
            embargo_until=datetime.now(timezone.utc) - timedelta(minutes=1),
        )
        self.assertTrue(study.is_publicly_visible(None))


if __name__ == "__main__":
    unittest.main()

