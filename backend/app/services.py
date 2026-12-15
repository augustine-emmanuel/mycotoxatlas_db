"""
MycoToxAtlas — Business logic services
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, case, and_
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import (
    AccessionCounter,
    MsaCounter,
    Sample,
    Study,
    User,
    RefCountry,
    RefMethod,
    RecordStatus,
    Analysis,
    Result,
    UserScore,
)
from .cache import get_redis

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Accession / MSA number generation
# ---------------------------------------------------------------------------

def generate_accession_number(db: Session, country_iso2: str) -> str:
    """Return a new accession number: {ISO2}_{YYYYMM}_{NNNN} e.g. NG_202501_0047."""
    year_month = datetime.now(timezone.utc).strftime("%Y%m")
    iso2 = country_iso2.upper()

    counter = (
        db.query(AccessionCounter)
        .filter(
            AccessionCounter.country_iso2 == iso2,
            AccessionCounter.year_month == year_month,
        )
        .with_for_update()
        .first()
    )
    if counter is None:
        counter = AccessionCounter(country_iso2=iso2, year_month=year_month, last_seq=0)
        db.add(counter)
        db.flush()

    counter.last_seq += 1
    return f"{iso2}_{year_month}_{counter.last_seq:04d}"


def assign_accession_numbers(db: Session, study_id: str) -> list[str]:
    """Assign MTA accession numbers to all samples in a study that lack one."""
    samples = (
        db.query(Sample)
        .filter(Sample.study_id == study_id, Sample.accession_number.is_(None))
        .all()
    )

    assigned: list[str] = []
    for sample in samples:
        country = db.query(RefCountry).filter(RefCountry.id == sample.country_id).first()
        if not country:
            logger.warning("Sample %s has no valid country — skipping accession", sample.id)
            continue
        sample.accession_number = generate_accession_number(db, country.iso2)
        assigned.append(sample.accession_number)

    return assigned


def generate_msa_number(db: Session) -> str:
    """Return a new MSA number: MSA-{YYYY}-{NNNN} e.g. MSA-2025-0012."""
    year = datetime.now(timezone.utc).strftime("%Y")
    counter = (
        db.query(MsaCounter)
        .filter(MsaCounter.year == year)
        .with_for_update()
        .first()
    )
    if counter is None:
        counter = MsaCounter(year=year, last_seq=0)
        db.add(counter)
        db.flush()

    counter.last_seq += 1
    return f"MSA-{year}-{counter.last_seq:04d}"


def assign_msa_number(db: Session, study_id: str) -> str | None:
    """Assign an MSA number to a study that lacks one. Returns the number or None."""
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        return None
    if study.msa_number:
        return study.msa_number
    study.msa_number = generate_msa_number(db)
    return study.msa_number


# ---------------------------------------------------------------------------
# Leaderboard periods
# ---------------------------------------------------------------------------

def _period_since(period: str) -> datetime | None:
    """Return the earliest datetime for a leaderboard period, or None for all-time."""
    now = datetime.now(timezone.utc)
    return {
        "all": None,
        "60days": now - timedelta(days=60),
        "30days": now - timedelta(days=30),
    }[period]


LEADERBOARD_PERIODS = ("all", "60days", "30days")

def _leaderboard_key(period: str) -> str:
    return f"leaderboard:{period}"


# ---------------------------------------------------------------------------
# Score calculation
# ---------------------------------------------------------------------------

_COMPLETENESS_FIELDS = 8  # number of optional fields tracked


def _calculate_user_score_db(db: Session, user_id, since: datetime | None = None) -> dict:
    """
    Compute contribution scores for *user_id* from approved studies.

    Returns a dict with: total_score, approved_studies, total_samples,
    total_results, avg_completeness.
    """
    # ── Approved study count ────────────────────────────────────────────────
    study_q = db.query(func.count(Study.id)).filter(
        Study.submitted_by == user_id,
        Study.status == RecordStatus.approved,
    )
    if since:
        study_q = study_q.filter(Study.reviewed_at >= since)
    approved_studies: int = study_q.scalar() or 0

    # ── Per-sample subquery ─────────────────────────────────────────────────
    def _flag(expr):
        """Cast a boolean column expression to 0/1."""
        return case((expr, 1), else_=0)

    sample_q = (
        db.query(
            Sample.id.label("sample_id"),
            func.min(RefMethod.confidence_tier).label("best_tier"),
            func.count(Result.id).label("result_count"),
            _flag(and_(Sample.latitude.isnot(None),   Sample.longitude.isnot(None))).label("has_geo"),
            _flag(and_(Sample.moisture_content_pct.isnot(None), Sample.water_activity.isnot(None))).label("has_moisture"),
            _flag(and_(Sample.storage_type.isnot(None), Sample.storage_duration_days.isnot(None))).label("has_storage"),
            _flag(Sample.fungal_species.isnot(None)).label("has_fungal"),
            _flag(Sample.crop_variety.isnot(None)).label("has_crop"),
            _flag(Sample.collection_season.isnot(None)).label("has_season"),
            _flag(Sample.production_system.isnot(None)).label("has_system"),
            case(
                (and_(Sample.is_composite.is_(True), Sample.n_units_composited.isnot(None)), 1),
                (Sample.is_composite.is_(False), 1),
                else_=0,
            ).label("has_composite"),
        )
        .join(Study, Study.id == Sample.study_id)
        .outerjoin(Analysis, Analysis.sample_id == Sample.id)
        .outerjoin(RefMethod, RefMethod.id == Analysis.method_id)
        .outerjoin(Result, Result.analysis_id == Analysis.id)
        .filter(
            Study.submitted_by == user_id,
            Study.status == RecordStatus.approved,
        )
        .group_by(Sample.id)
    )
    if since:
        sample_q = sample_q.filter(Study.reviewed_at >= since)

    sq = sample_q.subquery()

    # ── Score + completeness expressions ────────────────────────────────────
    tier_score = case(
        (sq.c.best_tier == 1, 5),
        (sq.c.best_tier == 2, 3),
        (sq.c.best_tier == 3, 1),
        else_=0,
    )

    sample_score_expr = (
        tier_score
        + sq.c.has_geo       * 3
        + sq.c.has_moisture  * 3
        + sq.c.has_storage   * 2
        + sq.c.has_fungal    * 2
        + sq.c.has_crop      * 1
        + sq.c.has_season    * 1
        + sq.c.has_system    * 1
        + sq.c.has_composite * 1
    )

    completeness_expr = (
        (
            sq.c.has_geo + sq.c.has_moisture + sq.c.has_storage
            + sq.c.has_fungal + sq.c.has_crop + sq.c.has_season
            + sq.c.has_system + sq.c.has_composite
        )
        * 100.0
        / _COMPLETENESS_FIELDS
    )

    # ── Final aggregation ───────────────────────────────────────────────────
    agg = db.query(
        func.count(sq.c.sample_id).label("total_samples"),
        func.coalesce(func.sum(sample_score_expr), 0).label("sample_score"),
        func.coalesce(func.sum(sq.c.result_count), 0).label("total_results"),
        func.coalesce(func.avg(completeness_expr), 0).label("avg_completeness"),
    ).one()

    total_score = (approved_studies * 10) + int(agg.sample_score or 0)

    return {
        "total_score":      int(total_score),
        "approved_studies": int(approved_studies),
        "total_samples":    int(agg.total_samples or 0),
        "total_results":    int(agg.total_results or 0),
        "avg_completeness": int(agg.avg_completeness or 0),
    }


# ---------------------------------------------------------------------------
# Leaderboard
# ---------------------------------------------------------------------------

def get_leaderboard(db: Session, period: str = "all", limit: int = 100) -> list[dict]:
    redis = get_redis()
    key = _leaderboard_key(period)

    top = redis.zrevrange(key, 0, limit - 1, withscores=True)

    if top:
        user_ids = [uid for uid, _ in top]
        scores   = {uid: int(score) for uid, score in top}
    else:
        # Cold cache — fall back to DB and repopulate Redis
        rows = (
            db.query(UserScore.user_id, UserScore.total_score)
            .filter(UserScore.period == period)
            .order_by(UserScore.total_score.desc())
            .limit(limit)
            .all()
        )
        user_ids = [str(r.user_id) for r in rows]
        scores   = {str(r.user_id): r.total_score for r in rows}

        if scores:
            try:
                redis.zadd(key, scores)
            except Exception:
                logger.warning("Redis repopulation failed for leaderboard key '%s'", key)

    if not user_ids:
        return []

    users = (
        db.query(User.id, User.full_name, User.institution, User.country_id)
        .filter(User.id.in_(user_ids))
        .all()
    )
    user_map = {str(u.id): u for u in users}

    return [
        {
            "user_id":     uid,
            "full_name":   user_map[uid].full_name,
            "institution": user_map[uid].institution or "—",
            "country_id":  user_map[uid].country_id,
            "total_score": scores[uid],
        }
        for uid in user_ids
        if uid in user_map
    ]

###
# ---------------------------------------------------------------------------
# Score refresh  (called on every sample approval / edit)
# ---------------------------------------------------------------------------


def refresh_user_score(db: Session, user_id) -> None:
    """Recalculate and persist scores for all leaderboard periods."""
    redis = get_redis()
    all_stats = {}

    for period in LEADERBOARD_PERIODS:
        since = _period_since(period)
        stats = _calculate_user_score_db(db, user_id, since)
        all_stats[period] = stats

        stmt = (
            pg_insert(UserScore)
            .values(
                user_id=user_id,
                period=period,
                updated_at=datetime.now(timezone.utc),
                completeness_sum=0,  # ← satisfy the column
                **stats,
            )
            .on_conflict_do_update(
                index_elements=["user_id", "period"],
                set_={
                    **stats,
                    "completeness_sum": 0,
                    "updated_at": datetime.now(timezone.utc),
                },
            )
        )
        db.execute(stmt)

    db.commit()

    # Sync Redis after successful commit
    for period, stats in all_stats.items():
        try:
            redis.zadd(_leaderboard_key(period), {str(user_id): stats["total_score"]})
        except Exception:
            logger.warning("Redis zadd failed for user %s period '%s'", user_id, period)