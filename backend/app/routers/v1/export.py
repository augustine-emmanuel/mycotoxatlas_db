# =============================================================================
# MycotoxAtlas — Public API: Export
# backend/app/routers/v1/export.py
#
# Prefix:  /api/v1/public/export
# Auth:    API key required (researcher or institutional tier only)
#
# Endpoints:
#   GET /csv    — streaming CSV export
#   GET /json   — streaming JSON export
#
# Row limits (from settings):
#   researcher:    10,000 rows
#   institutional: 100,000 rows
#   public:        blocked entirely
# =============================================================================

from __future__ import annotations

import csv
import io
import json
import logging
from typing import AsyncIterator, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database_async import get_async_db
from app.models import (
    Analysis,
    RecordStatus,
    RefCommodity,
    RefCountry,
    RefMethod,
    RefToxin,
    Result,
    Sample,
    Study,
)
from settings import settings

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/export",
    tags=["Public — Export"],
)


# ── Auth guard ─────────────────────────────────────────────────────────────────

def require_api_key(request: Request) -> str:
    """
    Dependency: blocks public (unauthenticated) requests.
    Reads request.state set by ApiKeyMiddleware.
    """
    tier = getattr(request.state, "api_tier", "public")
    if tier == "public":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "success": False,
                "error": {
                    "code":    "API_KEY_REQUIRED",
                    "message": (
                        "Export endpoints require an API key. "
                        "Subscribe at mycotoxatlas.org/api-access"
                    ),
                },
            },
        )
    return tier


def get_row_limit(tier: str) -> int:
    """Return max export rows for the given tier."""
    if tier == "institutional":
        return settings.EXPORT_MAX_ROWS_INSTITUTIONAL
    return settings.EXPORT_MAX_ROWS_RESEARCHER


# ── Flat export query ──────────────────────────────────────────────────────────
# Denormalised rows — one row per result (toxin measurement).
# Joins: sample → study, ref_country, ref_commodity,
#              → analysis → ref_method
#                         → result → ref_toxin

EXPORT_QUERY = text("""
SELECT
    -- Provenance
    st.msa_number,
    st.title            AS study_title,
    st.doi,
    st.year             AS publication_year,
    st.source_type,
    st.quality_tier,
    st.final_score,

    -- Sample / occurrence
    sa.accession_number AS mta_number,
    rc.iso2             AS country_iso2,
    rc.name             AS country_name,
    rc.au_region,
    sa.region,
    sa.district,
    sa.latitude,
    sa.longitude,
    sa.geo_precision,
    sa.collection_year,
    sa.collection_season,
    sa.food_chain_stage,
    c.name              AS commodity,
    c.category          AS commodity_category,
    sa.commodity_detail,
    sa.is_composite,
    sa.n_units_composited,
    sa.sample_weight_g,
    sa.production_system,
    sa.storage_type,
    sa.storage_duration_days,
    sa.moisture_content_pct,
    sa.water_activity,

    -- Analysis
    m.name              AS analytical_method,
    m.abbreviation      AS method_abbreviation,
    m.category          AS method_category,
    m.confidence_tier   AS method_confidence_tier,
    an.laboratory_name,
    an.is_accredited,
    an.recovery_pct,
    an.analysis_year,

    -- Result
    t.name              AS mycotoxin,
    t.abbreviation      AS mycotoxin_abbreviation,
    t.group_name        AS mycotoxin_group,
    t.cas_number,
    r.n_samples_tested,
    r.n_samples_positive,
    r.pct_positive,
    r.concentration_mean,
    r.concentration_median,
    r.concentration_min,
    r.concentration_max,
    r.concentration_sd,
    r.lod,
    r.loq,
    r.unit,
    r.below_lod_stored_as,
    r.exceeds_national_limit,
    r.exceeds_codex_limit

FROM results r
JOIN analyses    an ON an.id = r.analysis_id
JOIN samples     sa ON sa.id = an.sample_id
JOIN studies     st ON st.id = sa.study_id
JOIN ref_toxins   t ON  t.id = r.toxin_id
JOIN ref_methods  m ON  m.id = an.method_id
JOIN ref_countries rc ON rc.id = sa.country_id
JOIN ref_commodities c ON  c.id = sa.commodity_id
WHERE st.status = 'approved'
  AND (st.is_embargoed IS FALSE OR st.embargo_until <= now())
  AND (:country     IS NULL OR rc.iso2        = :country)
  AND (:mycotoxin   IS NULL OR t.name         ILIKE :mycotoxin_like
                            OR t.abbreviation ILIKE :mycotoxin_like)
  AND (:commodity   IS NULL OR c.name         ILIKE :commodity_like)
  AND (:year_from   IS NULL OR st.year        >= :year_from)
  AND (:year_to     IS NULL OR st.year        <= :year_to)
  AND (:quality_tier IS NULL OR st.quality_tier = :quality_tier)
ORDER BY st.year DESC, sa.accession_number, t.name
LIMIT  :row_limit
OFFSET :row_offset
""")

COUNT_QUERY = text("""
SELECT COUNT(*) FROM results r
JOIN analyses    an ON an.id = r.analysis_id
JOIN samples     sa ON sa.id = an.sample_id
JOIN studies     st ON st.id = sa.study_id
JOIN ref_toxins   t ON  t.id = r.toxin_id
JOIN ref_countries rc ON rc.id = sa.country_id
JOIN ref_commodities c ON  c.id = sa.commodity_id
WHERE st.status = 'approved'
  AND (st.is_embargoed IS FALSE OR st.embargo_until <= now())
  AND (:country     IS NULL OR rc.iso2        = :country)
  AND (:mycotoxin   IS NULL OR t.name         ILIKE :mycotoxin_like
                            OR t.abbreviation ILIKE :mycotoxin_like)
  AND (:commodity   IS NULL OR c.name         ILIKE :commodity_like)
  AND (:year_from   IS NULL OR st.year        >= :year_from)
  AND (:year_to     IS NULL OR st.year        <= :year_to)
  AND (:quality_tier IS NULL OR st.quality_tier = :quality_tier)
""")


def _build_params(
    country:      Optional[str],
    mycotoxin:    Optional[str],
    commodity:    Optional[str],
    year_from:    Optional[int],
    year_to:      Optional[int],
    quality_tier: Optional[str],
    row_limit:    int,
    row_offset:   int,
) -> dict:
    return {
        "country":        country.upper() if country else None,
        "mycotoxin":      mycotoxin or None,
        "mycotoxin_like": f"%{mycotoxin}%" if mycotoxin else None,
        "commodity":      commodity or None,
        "commodity_like": f"%{commodity}%" if commodity else None,
        "year_from":      year_from,
        "year_to":        year_to,
        "quality_tier":   quality_tier,
        "row_limit":      row_limit,
        "row_offset":     row_offset,
    }


# ── CSV export ─────────────────────────────────────────────────────────────────

async def _csv_generator(rows) -> AsyncIterator[str]:
    """Yield CSV rows as strings for StreamingResponse."""
    if not rows:
        yield ""
        return

    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=list(rows[0]._fields),
        extrasaction="ignore",
        lineterminator="\n",
    )
    writer.writeheader()
    yield output.getvalue()

    for row in rows:
        output = io.StringIO()
        writer = csv.DictWriter(
            output,
            fieldnames=list(row._fields),
            extrasaction="ignore",
            lineterminator="\n",
        )
        writer.writerow(row._asdict())
        yield output.getvalue()


@router.get(
    "/csv",
    summary="Export occurrence data as CSV",
    description=(
        "Stream a flat CSV export of mycotoxin occurrence records. "
        "Each row is one toxin measurement, denormalised with full provenance.\n\n"
        "**Requires API key.** Row limits by tier:\n"
        "- Researcher: 10,000 rows\n"
        "- Institutional: 100,000 rows\n\n"
        "Apply filters to narrow the export — unfiltered exports against "
        "large datasets will hit the row limit."
    ),
    response_class=StreamingResponse,
    responses={
        403: {"description": "API key required"},
        422: {"description": "Invalid filter parameters"},
    },
)
async def export_csv(
    request:      Request,
    country:      Optional[str] = Query(None, description="ISO2 country code"),
    mycotoxin:    Optional[str] = Query(None, description="Toxin name or abbreviation"),
    commodity:    Optional[str] = Query(None, description="Commodity name"),
    year_from:    Optional[int] = Query(None, ge=1900, le=2100),
    year_to:      Optional[int] = Query(None, ge=1900, le=2100),
    quality_tier: Optional[str] = Query(None),
    offset:       int           = Query(0, ge=0),
    tier:         str           = Depends(require_api_key),
    db:           AsyncSession  = Depends(get_async_db),
):
    row_limit = get_row_limit(tier)
    params    = _build_params(
        country, mycotoxin, commodity,
        year_from, year_to, quality_tier,
        row_limit, offset,
    )

    result = await db.execute(EXPORT_QUERY, params)
    rows   = result.fetchall()

    logger.info(
        "export.csv tier=%s rows=%d key_id=%s",
        tier, len(rows),
        getattr(request.state, "api_key_id", None),
    )

    filename = _export_filename("csv", country, mycotoxin, commodity)

    return StreamingResponse(
        _csv_generator(rows),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Total-Rows":        str(len(rows)),
            "X-Row-Limit":         str(row_limit),
        },
    )


# ── JSON export ────────────────────────────────────────────────────────────────

async def _json_generator(rows, total: int, params: dict) -> AsyncIterator[str]:
    """
    Stream JSON array without loading all rows into memory at once.
    Yields the envelope header, then each data row, then the closing.
    """
    yield (
        '{"success":true,'
        f'"total":{total},'
        f'"returned":{len(rows)},'
        '"meta":{"source":"MycotoxAtlas","licence":"CC-BY-4.0",'
        f'"filters":{json.dumps({k: v for k, v in params.items() if v and k not in ("row_limit","row_offset","mycotoxin_like","commodity_like")})}}},'
        '"data":['
    )

    for i, row in enumerate(rows):
        comma = "," if i < len(rows) - 1 else ""
        yield json.dumps(dict(row._asdict()), default=str) + comma

    yield "]}"


@router.get(
    "/json",
    summary="Export occurrence data as JSON",
    description=(
        "Stream a JSON export of mycotoxin occurrence records. "
        "Each item is one toxin measurement with full provenance.\n\n"
        "**Requires API key.** Same row limits as CSV export.\n\n"
        "Response includes a `meta` block with source attribution "
        "and licence information for FAIR compliance."
    ),
    response_class=StreamingResponse,
    responses={
        403: {"description": "API key required"},
        422: {"description": "Invalid filter parameters"},
    },
)
async def export_json(
    request:      Request,
    country:      Optional[str] = Query(None, description="ISO2 country code"),
    mycotoxin:    Optional[str] = Query(None, description="Toxin name or abbreviation"),
    commodity:    Optional[str] = Query(None, description="Commodity name"),
    year_from:    Optional[int] = Query(None, ge=1900, le=2100),
    year_to:      Optional[int] = Query(None, ge=1900, le=2100),
    quality_tier: Optional[str] = Query(None),
    offset:       int           = Query(0, ge=0),
    tier:         str           = Depends(require_api_key),
    db:           AsyncSession  = Depends(get_async_db),
):
    row_limit = get_row_limit(tier)
    params    = _build_params(
        country, mycotoxin, commodity,
        year_from, year_to, quality_tier,
        row_limit, offset,
    )

    # Get total count for envelope
    count_params = {k: v for k, v in params.items()
                   if k not in ("row_limit", "row_offset")}
    count_params.update({"row_limit": row_limit, "row_offset": offset})
    total = await db.scalar(COUNT_QUERY, count_params) or 0

    result = await db.execute(EXPORT_QUERY, params)
    rows   = result.fetchall()

    logger.info(
        "export.json tier=%s rows=%d key_id=%s",
        tier, len(rows),
        getattr(request.state, "api_key_id", None),
    )

    filename = _export_filename("json", country, mycotoxin, commodity)

    return StreamingResponse(
        _json_generator(rows, total, params),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Total-Rows":        str(total),
            "X-Row-Limit":         str(row_limit),
        },
    )


# ── Helpers ────────────────────────────────────────────────────────────────────

def _export_filename(
    fmt:       str,
    country:   Optional[str],
    mycotoxin: Optional[str],
    commodity: Optional[str],
) -> str:
    parts = ["mycotoxatlas"]
    if country:
        parts.append(country.lower())
    if mycotoxin:
        parts.append(mycotoxin.lower().replace(" ", "_"))
    if commodity:
        parts.append(commodity.lower().replace(" ", "_"))
    return "_".join(parts) + f".{fmt}"
