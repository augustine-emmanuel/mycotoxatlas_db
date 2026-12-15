# =============================================================================
# MycotoxAtlas — Public API: Search
# backend/app/routers/v1/search.py
#
# Prefix:  /api/v1/public/search
# Auth:    none required — public tier
#
# Endpoints:
#   GET /                  federated full-text search
#   GET /suggest           autocomplete (Redis-cached)
#   GET /accession/{code}  direct accession lookup (MSA or MTA)
# =============================================================================

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.search_service import (
    autocomplete,
    federated_search,
    lookup_accession,
)
from app.database_async import get_async_db
from app.schemas import (
    ErrorResponse,
    FederatedSearchResponse,
    SuggestResponse,
)

router = APIRouter(
    prefix="/search",
    tags=["Public — Search"],
)


# ── GET /api/v1/public/search ──────────────────────────────────────────────────

@router.get(
    "/",
    response_model=FederatedSearchResponse,
    responses={422: {"model": ErrorResponse}},
    summary="Federated full-text search",
    description=(
        "Search across studies and occurrences using full-text search. "
        "Returns ranked results grouped by entity type.\n\n"
        "**Query examples:**\n"
        "- `aflatoxin nigeria maize`\n"
        "- `ochratoxin wheat storage`\n"
        "- `MSA-2024-0001`\n"
        "- `NG_202401_0001`\n\n"
        "Accession numbers are detected automatically and resolved via exact "
        "match with trigram fuzzy fallback."
    ),
)
async def search(
    q: str = Query(
        ...,
        min_length=2,
        max_length=200,
        description="Search query — free text, toxin name, commodity, accession number",
    ),
    entity_type: Optional[str] = Query(
        None,
        description="Restrict results to: study | occurrence",
        pattern="^(study|occurrence)$",
    ),
    country: Optional[str] = Query(
        None,
        description="Filter by ISO2 country code, e.g. NG",
        min_length=2,
        max_length=2,
    ),
    year_from: Optional[int] = Query(None, ge=1900, le=2100),
    year_to:   Optional[int] = Query(None, ge=1900, le=2100),
    limit:  int = Query(20, ge=1, le=50,  description="Results per entity bucket"),
    offset: int = Query(0,  ge=0,         description="Pagination offset"),
    db: AsyncSession = Depends(get_async_db),
):
    # ── Accession shortcut ─────────────────────────────────────────────────────
    # If the query looks like an accession number, resolve it directly
    # rather than running FTS — faster and more precise.
    from app.core.search_service import _is_accession
    if _is_accession(q):
        result = await lookup_accession(db, q)
        if result is None:
            raise HTTPException(
                status_code=404,
                detail={
                    "success": False,
                    "error": {
                        "code":    "NOT_FOUND",
                        "message": f"Accession {q!r} not found",
                    },
                },
            )
        # Wrap in federated envelope for consistent response shape
        from app.schemas import PaginatedResponse, SearchResultItem
        single = PaginatedResponse[SearchResultItem](
            count=1, total=1, limit=1, offset=0, data=[result]
        )
        empty  = PaginatedResponse[SearchResultItem](
            count=0, total=0, limit=1, offset=0, data=[]
        )
        entity = result.get("entity_type", "study")
        return FederatedSearchResponse(
            query       = q,
            studies     = single if entity == "study"     else empty,
            occurrences = single if entity == "occurrence" else empty,
        )

    # ── Full-text search ───────────────────────────────────────────────────────
    return await federated_search(
        db           = db,
        q            = q,
        limit        = limit,
        offset       = offset,
        entity_type  = entity_type,
        country_iso2 = country,
        year_from    = year_from,
        year_to      = year_to,
    )


# ── GET /api/v1/public/search/suggest ─────────────────────────────────────────

@router.get(
    "/suggest",
    response_model=SuggestResponse,
    responses={422: {"model": ErrorResponse}},
    summary="Autocomplete suggestions",
    description=(
        "Returns up to 8 autocomplete suggestions as the user types. "
        "Covers mycotoxin names/abbreviations, commodities, countries, "
        "and MSA accession numbers.\n\n"
        "Results are cached in Redis — typical response time <5ms.\n\n"
        "**Example:** `?q=aflat` → Aflatoxin B1, Aflatoxin G1, Aflatoxin M1 ..."
    ),
)
async def suggest(
    q: str = Query(
        ...,
        min_length=2,
        max_length=100,
        description="Partial search term",
    ),
    category: Optional[str] = Query(
        None,
        description="Restrict to: mycotoxin | commodity | country | msa",
        pattern="^(mycotoxin|commodity|country|msa)$",
    ),
    limit: int = Query(8, ge=1, le=20),
    db: AsyncSession = Depends(get_async_db),
):
    return await autocomplete(db=db, q=q, limit=limit, category=category)


# ── GET /api/v1/public/search/accession/{code} ────────────────────────────────

@router.get(
    "/accession/{code}",
    summary="Direct accession lookup",
    description=(
        "Resolve any accession number directly to its record. "
        "Accepts both MSA study numbers (`MSA-2024-0001`) and "
        "MTA occurrence numbers (`NG_202401_0001`).\n\n"
        "Uses exact match with trigram fuzzy fallback — "
        "partial or zero-padded variants are handled automatically."
    ),
    responses={
        404: {"model": ErrorResponse},
    },
)
async def accession_lookup(
    code: str,
    db:   AsyncSession = Depends(get_async_db),
):
    result = await lookup_accession(db, code)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {
                    "code":    "NOT_FOUND",
                    "message": f"Accession {code!r} not found or study not approved",
                },
            },
        )
    return {"success": True, "data": result}
