# =============================================================================
# MycotoxAtlas — Public API: Studies
# backend/app/routers/v1/studies.py
#
# Prefix:  /api/v1/public/studies
# Auth:    optional API key (public tier if absent)
# Access:  approved studies only — no internal fields exposed
# =============================================================================

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database_async import get_async_db
from app.models import RecordStatus, Sample, Study
from app.schemas import (
    ErrorResponse,
    PaginatedResponse,
    PublicStudyOut,
)

router = APIRouter(
    prefix="/studies",
    tags=["Public — Studies"],
)

# ── Dependency: enforce max pagination limit ───────────────────────────────────

def pagination(
    limit:  int = Query(50,  ge=1,  le=100,  description="Records per page (max 100)"),
    offset: int = Query(0,   ge=0,           description="Pagination offset"),
) -> tuple[int, int]:
    return limit, offset


# ── Helpers ────────────────────────────────────────────────────────────────────

def _apply_filters(stmt, *, year_from, year_to, source_type, quality_tier):
    if year_from:
        stmt = stmt.where(Study.year >= year_from)
    if year_to:
        stmt = stmt.where(Study.year <= year_to)
    if source_type:
        stmt = stmt.where(Study.source_type == source_type)
    if quality_tier:
        stmt = stmt.where(Study.quality_tier == quality_tier)
    return stmt


# ── GET /api/v1/public/studies ─────────────────────────────────────────────────

@router.get(
    "/",
    response_model=PaginatedResponse[PublicStudyOut],
    responses={422: {"model": ErrorResponse}},
    summary="List approved studies",
    description=(
        "Returns a paginated list of approved studies. "
        "Filter by year range, source type, or quality tier. "
        "Each record includes full provenance: MSA number, DOI, authors, journal."
    ),
)
async def list_studies(
    request:      Request,
    year_from:    Optional[int] = Query(None, ge=1900, le=2100, description="Filter from publication year"),
    year_to:      Optional[int] = Query(None, ge=1900, le=2100, description="Filter to publication year"),
    source_type:  Optional[str] = Query(None, description="e.g. peer_reviewed, grey_literature"),
    quality_tier: Optional[str] = Query(None, description="e.g. high, medium, low"),
    pagination:   tuple[int, int] = Depends(pagination),
    db:           AsyncSession = Depends(get_async_db),
):
    limit, offset = pagination

    base = (
        select(Study)
        .where(
            Study.status == RecordStatus.approved,
            (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
        )
    )
    base = _apply_filters(
        base,
        year_from=year_from,
        year_to=year_to,
        source_type=source_type,
        quality_tier=quality_tier,
    )

    # Total count for pagination envelope
    count_stmt = select(func.count()).select_from(base.subquery())
    total      = await db.scalar(count_stmt) or 0

    # Fetch page
    rows = await db.scalars(
        base.order_by(Study.year.desc(), Study.created_at.desc())
            .limit(limit)
            .offset(offset)
    )
    studies = rows.all()

    # Inject sample_count per study (single extra query, not N+1)
    study_ids  = [s.id for s in studies]
    count_rows = await db.execute(
        select(Sample.study_id, func.count(Sample.id).label("n"))
        .where(Sample.study_id.in_(study_ids))
        .group_by(Sample.study_id)
    )
    sample_counts = {row.study_id: row.n for row in count_rows}

    out = []
    for s in studies:
        item             = PublicStudyOut.model_validate(s)
        item.sample_count = sample_counts.get(s.id, 0)
        out.append(item)

    return PaginatedResponse(
        count  = len(out),
        total  = total,
        limit  = limit,
        offset = offset,
        data   = out,
    )


# ── GET /api/v1/public/studies/{msa_number} ───────────────────────────────────

@router.get(
    "/{msa_number}",
    response_model=PublicStudyOut,
    responses={
        404: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
    },
    summary="Get study by MSA number",
    description=(
        "Retrieve a single approved study by its MSA accession number. "
        "Example: `MSA-2024-0001`."
    ),
)
async def get_study(
    msa_number: str,
    db: AsyncSession = Depends(get_async_db),
):
    row = await db.scalar(
        select(Study).where(
            Study.msa_number == msa_number,
            Study.status     == RecordStatus.approved,
            (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
        )
    )
    if not row:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {
                    "code":    "NOT_FOUND",
                    "message": f"Study {msa_number!r} not found or not yet approved",
                },
            },
        )

    # Sample count
    n = await db.scalar(
        select(func.count(Sample.id)).where(Sample.study_id == row.id)
    )
    out              = PublicStudyOut.model_validate(row)
    out.sample_count = n or 0
    return out


# ── GET /api/v1/public/studies/{msa_number}/samples ───────────────────────────
# Convenience: list sample accession numbers belonging to a study.
# Full sample detail is at /api/v1/public/occurrences/{mta_number}.

@router.get(
    "/{msa_number}/samples",
    summary="List sample accessions for a study",
    description=(
        "Returns the MTA accession numbers of all samples belonging to a study. "
        "Use the occurrences endpoint to fetch full sample detail."
    ),
)
async def list_study_samples(
    msa_number:  str,
    pagination:  tuple[int, int] = Depends(pagination),
    db:          AsyncSession = Depends(get_async_db),
):
    limit, offset = pagination

    study = await db.scalar(
        select(Study).where(
            Study.msa_number == msa_number,
            Study.status     == RecordStatus.approved,
            (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
        )
    )
    if not study:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {
                    "code":    "NOT_FOUND",
                    "message": f"Study {msa_number!r} not found",
                },
            },
        )

    total = await db.scalar(
        select(func.count(Sample.id)).where(Sample.study_id == study.id)
    ) or 0

    rows = await db.scalars(
        select(Sample.accession_number)
        .where(Sample.study_id == study.id)
        .order_by(Sample.accession_number)
        .limit(limit)
        .offset(offset)
    )

    return PaginatedResponse(
        count  = min(limit, total - offset),
        total  = total,
        limit  = limit,
        offset = offset,
        data   = [{"mta_number": r} for r in rows.all()],
    )
