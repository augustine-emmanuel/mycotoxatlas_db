# =============================================================================
# MycotoxAtlas — Public API: Occurrences
# backend/app/routers/v1/occurrences.py
#
# Prefix:  /api/v1/public/occurrences
# Auth:    optional API key (public tier if absent)
#
# An "occurrence" is the full chain:
#   Sample + Study provenance + Analysis + Results + ref data
#
# Join path:
#   studies → samples → analyses → results → ref_toxins
#                    ↘ ref_countries
#                    ↘ ref_commodities
#                    ↘ ref_methods (via analyses)
# =============================================================================

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database_async import get_async_db
from app.models import (
    Analysis,
    RecordStatus,
    RefCountry,
    RefCommodity,
    RefMethod,
    RefToxin,
    Result,
    Sample,
    Study,
)
from app.schemas import (
    ErrorResponse,
    PaginatedResponse,
    PublicAnalysisOut,
    PublicCommodityOut,
    PublicCountryOut,
    PublicMethodOut,
    PublicResultOut,
    PublicSampleOut,
    PublicToxinOut,
)

router = APIRouter(
    prefix="/occurrences",
    tags=["Public — Occurrences"],
)


# ── Pagination dependency ──────────────────────────────────────────────────────

def pagination(
    limit:  int = Query(50, ge=1, le=100, description="Records per page (max 100)"),
    offset: int = Query(0,  ge=0,         description="Pagination offset"),
) -> tuple[int, int]:
    return limit, offset


# ── Base approved-sample query ─────────────────────────────────────────────────

def _approved_samples_base():
    """
    Base select for samples belonging to approved studies.
    Always join Study to enforce the approved filter —
    never expose samples from draft/rejected studies.
    """
    return (
        select(Sample)
        .join(Study, Study.id == Sample.study_id)
        .where(
            Study.status == RecordStatus.approved,
            (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
        )
        .options(
            selectinload(Sample.study),
            selectinload(Sample.analyses).selectinload(Analysis.results)
                                         .selectinload(Result.analysis)
                                         .selectinload(Analysis.method),
            selectinload(Sample.analyses).selectinload(Analysis.results)
                                         .selectinload(Result.toxin),
        )
    )


def _apply_filters(
    stmt, *,
    country_iso2:  Optional[str],
    mycotoxin:     Optional[str],
    commodity:     Optional[str],
    year_from:     Optional[int],
    year_to:       Optional[int],
    quality_tier:  Optional[str],
    food_chain_stage: Optional[str],
):
    if country_iso2:
        stmt = stmt.join(RefCountry, RefCountry.id == Sample.country_id) \
                   .where(RefCountry.iso2 == country_iso2.upper())
    if commodity:
        stmt = stmt.join(RefCommodity, RefCommodity.id == Sample.commodity_id) \
                   .where(RefCommodity.name.ilike(f"%{commodity}%"))
    if mycotoxin:
        # Filter to samples that have at least one result for this toxin
        stmt = stmt.where(
            Sample.id.in_(
                select(Sample.id)
                .join(Analysis, Analysis.sample_id == Sample.id)
                .join(Result,   Result.analysis_id == Analysis.id)
                .join(RefToxin, RefToxin.id == Result.toxin_id)
                .where(RefToxin.name.ilike(f"%{mycotoxin}%") |
                       RefToxin.abbreviation.ilike(f"%{mycotoxin}%"))
            )
        )
    if year_from:
        stmt = stmt.where(Study.year >= year_from)
    if year_to:
        stmt = stmt.where(Study.year <= year_to)
    if quality_tier:
        stmt = stmt.where(Study.quality_tier == quality_tier)
    if food_chain_stage:
        stmt = stmt.where(Sample.food_chain_stage == food_chain_stage)
    return stmt


# ── Serialisation helpers ──────────────────────────────────────────────────────
# We build the output manually rather than relying purely on model_validate
# because the provenance fields (study_msa, study_title etc.) are injected
# from the Study relationship rather than direct Sample columns.

async def _serialise_sample(sample: Sample, db: AsyncSession) -> PublicSampleOut:
    # Load ref data not covered by selectinload above
    country   = await db.get(RefCountry,   sample.country_id)
    commodity = await db.get(RefCommodity, sample.commodity_id)

    study = sample.study

    analyses_out = []
    for analysis in sample.analyses:
        # Lab country name (optional)
        lab_country = None
        if analysis.lab_country_id:
            lc = await db.get(RefCountry, analysis.lab_country_id)
            lab_country = lc.name if lc else None

        method = await db.get(RefMethod, analysis.method_id)

        results_out = []
        for result in analysis.results:
            toxin = await db.get(RefToxin, result.toxin_id)
            results_out.append(PublicResultOut(
                toxin                 = PublicToxinOut.model_validate(toxin),
                n_samples_tested      = result.n_samples_tested,
                n_samples_positive    = result.n_samples_positive,
                pct_positive          = result.pct_positive,
                concentration_mean    = result.concentration_mean,
                concentration_median  = result.concentration_median,
                concentration_min     = result.concentration_min,
                concentration_max     = result.concentration_max,
                concentration_sd      = result.concentration_sd,
                lod                   = result.lod,
                loq                   = result.loq,
                unit                  = result.unit,
                below_lod_stored_as   = result.below_lod_stored_as,
                exceeds_national_limit = result.exceeds_national_limit,
                exceeds_codex_limit   = result.exceeds_codex_limit,
            ))

        analyses_out.append(PublicAnalysisOut(
            method             = PublicMethodOut.model_validate(method),
            method_other       = analysis.method_other,
            laboratory_name    = analysis.laboratory_name,
            lab_country        = lab_country,
            is_accredited      = analysis.is_accredited,
            accreditation_body = analysis.accreditation_body,
            extraction_solvent = analysis.extraction_solvent,
            cleanup_method     = analysis.cleanup_method,
            crm_used           = analysis.crm_used,
            recovery_pct       = analysis.recovery_pct,
            analysis_year      = analysis.analysis_year,
            results            = results_out,
        ))

    return PublicSampleOut(
        accession_number  = sample.accession_number,
        study_msa         = study.msa_number,
        study_title       = study.title,
        study_doi         = study.doi,
        publication_year  = study.year,
        country           = PublicCountryOut.model_validate(country),
        region            = sample.region,
        district          = sample.district,
        latitude          = sample.latitude,
        longitude         = sample.longitude,
        geo_precision     = sample.geo_precision,
        commodity         = PublicCommodityOut.model_validate(commodity),
        commodity_detail  = sample.commodity_detail,
        food_chain_stage  = sample.food_chain_stage,
        collection_year   = sample.collection_year,
        collection_season = sample.collection_season,
        is_composite      = sample.is_composite,
        n_units_composited = sample.n_units_composited,
        sample_weight_g   = sample.sample_weight_g,
        production_system = sample.production_system,
        storage_type      = sample.storage_type,
        storage_duration_days = sample.storage_duration_days,
        moisture_content_pct  = sample.moisture_content_pct,
        water_activity        = sample.water_activity,
        fungal_species        = sample.fungal_species,
        analyses              = analyses_out,
    )


# ── GET /api/v1/public/occurrences ────────────────────────────────────────────

@router.get(
    "/",
    response_model=PaginatedResponse[PublicSampleOut],
    responses={422: {"model": ErrorResponse}},
    summary="List mycotoxin occurrence records",
    description=(
        "Returns paginated occurrence records with full provenance. "
        "Each record includes sample metadata, analytical method, "
        "concentration data, and the originating study citation.\n\n"
        "**Filters:** country (ISO2), mycotoxin name/abbreviation, "
        "commodity, year range, quality tier, food chain stage."
    ),
)
async def list_occurrences(
    country:      Optional[str] = Query(None, description="ISO2 country code, e.g. NG"),
    mycotoxin:    Optional[str] = Query(None, description="Toxin name or abbreviation, e.g. AFB1"),
    commodity:    Optional[str] = Query(None, description="Commodity name, e.g. Maize"),
    year_from:    Optional[int] = Query(None, ge=1900, le=2100),
    year_to:      Optional[int] = Query(None, ge=1900, le=2100),
    quality_tier: Optional[str] = Query(None, description="high | medium | low"),
    food_chain_stage: Optional[str] = Query(None, description="e.g. farm, storage, retail"),
    pagination:   tuple[int, int] = Depends(pagination),
    db:           AsyncSession = Depends(get_async_db),
):
    limit, offset = pagination

    base = _approved_samples_base()
    base = _apply_filters(
        base,
        country_iso2     = country,
        mycotoxin        = mycotoxin,
        commodity        = commodity,
        year_from        = year_from,
        year_to          = year_to,
        quality_tier     = quality_tier,
        food_chain_stage = food_chain_stage,
    )

    # Count
    count_stmt = select(func.count()).select_from(
        base.with_only_columns(Sample.id).subquery()
    )
    total = await db.scalar(count_stmt) or 0

    # Fetch page
    rows = await db.scalars(
        base.order_by(Study.year.desc(), Sample.accession_number)
            .limit(limit)
            .offset(offset)
    )
    samples = rows.unique().all()

    out = []
    for sample in samples:
        out.append(await _serialise_sample(sample, db))

    return PaginatedResponse(
        count  = len(out),
        total  = total,
        limit  = limit,
        offset = offset,
        data   = out,
    )


# ── GET /api/v1/public/occurrences/{mta_number} ───────────────────────────────

@router.get(
    "/{mta_number}",
    response_model=PublicSampleOut,
    responses={
        404: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
    },
    summary="Get occurrence by MTA accession number",
    description=(
        "Retrieve a single occurrence record by its MTA accession number. "
        "Example: `NG_202401_0001`. "
        "Returns full sample metadata, all analyses, and all toxin results."
    ),
)
async def get_occurrence(
    mta_number: str,
    db: AsyncSession = Depends(get_async_db),
):
    row = await db.scalar(
        _approved_samples_base()
        .where(Sample.accession_number == mta_number)
    )
    if not row:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {
                    "code":    "NOT_FOUND",
                    "message": f"Occurrence {mta_number!r} not found or study not approved",
                },
            },
        )
    return await _serialise_sample(row, db)


# ── GET /api/v1/public/occurrences/ref/countries ──────────────────────────────
# Convenience endpoints for filter dropdowns

@router.get(
    "/ref/countries",
    summary="List countries with occurrence data",
    description="Returns countries that have at least one approved occurrence record.",
)
async def list_countries(db: AsyncSession = Depends(get_async_db)):
    rows = await db.execute(
        select(RefCountry)
        .where(
            RefCountry.id.in_(
                select(Sample.country_id)
                .join(Study, Study.id == Sample.study_id)
                .where(
                    Study.status == RecordStatus.approved,
                    (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
                )
                .distinct()
            )
        )
        .order_by(RefCountry.name)
    )
    countries = rows.scalars().all()
    return {
        "success": True,
        "count":   len(countries),
        "data": [
            {"iso2": c.iso2, "iso3": c.iso3, "name": c.name,
             "un_region": c.un_region, "au_region": c.au_region}
            for c in countries
        ],
    }


@router.get(
    "/ref/mycotoxins",
    summary="List mycotoxins with occurrence data",
    description="Returns toxins that appear in at least one approved result record.",
)
async def list_mycotoxins(db: AsyncSession = Depends(get_async_db)):
    rows = await db.execute(
        select(RefToxin)
        .where(
            RefToxin.id.in_(
                select(Result.toxin_id)
                .join(Analysis, Analysis.id == Result.analysis_id)
                .join(Sample,   Sample.id   == Analysis.sample_id)
                .join(Study,    Study.id    == Sample.study_id)
                .where(
                    Study.status == RecordStatus.approved,
                    (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
                )
                .distinct()
            )
        )
        .order_by(RefToxin.name)
    )
    toxins = rows.scalars().all()
    return {
        "success": True,
        "count":   len(toxins),
        "data": [
            {"name": t.name, "abbreviation": t.abbreviation,
             "group_name": t.group_name, "cas_number": t.cas_number,
             "iarc_classification": t.iarc_classification}
            for t in toxins
        ],
    }


@router.get(
    "/ref/commodities",
    summary="List commodities with occurrence data",
    description="Returns commodities that appear in at least one approved sample.",
)
async def list_commodities(db: AsyncSession = Depends(get_async_db)):
    rows = await db.execute(
        select(RefCommodity)
        .where(
            RefCommodity.id.in_(
                select(Sample.commodity_id)
                .join(Study, Study.id == Sample.study_id)
                .where(
                    Study.status == RecordStatus.approved,
                    (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
                )
                .distinct()
            )
        )
        .order_by(RefCommodity.name)
    )
    commodities = rows.scalars().all()
    return {
        "success": True,
        "count":   len(commodities),
        "data": [
            {"name": c.name, "category": c.category, "codex_code": c.codex_code}
            for c in commodities
        ],
    }
