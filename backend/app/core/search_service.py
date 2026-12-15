# =============================================================================
# MycotoxAtlas — Search Service  (rewrite)
# backend/app/core/search_service.py
#
# Uses: AsyncSession (SQLAlchemy async)
# Queried surfaces:
#   - mv_search_index   (federated FTS across studies + occurrences)
#   - mv_autocomplete   (prefix/trigram suggest)
#   - studies / samples (direct accession lookup)
#
# Graceful fallback: if mv_search_index doesn't exist yet (migration pending),
# falls back to direct table queries so the endpoint never 500s.
# =============================================================================

from __future__ import annotations

import json
import logging
import re
from typing import Optional

from sqlalchemy import func, select, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    MvAutocomplete,
    MvSearchIndex,
    RecordStatus,
    Sample,
    Study,
)
from app.schemas import (
    FederatedSearchResponse,
    PaginatedResponse,
    SearchResultItem,
    SuggestItem,
    SuggestResponse,
)
from settings import settings

logger = logging.getLogger(__name__)

# ── Accession patterns ────────────────────────────────────────────────────────
_MSA_RE = re.compile(r"^MSA-\d{4}-\d+$",     re.IGNORECASE)
_MTA_RE = re.compile(r"^[A-Z]{2}_\d{6}_\d+$", re.IGNORECASE)

_SUGGEST_KEY = "mta:suggest:{cat}:{q}"
_REF_COUNTS  = "mta:search:ref:{name}"


def _is_msa(q: str) -> bool:
    return bool(_MSA_RE.match(q.strip()))

def _is_mta(q: str) -> bool:
    return bool(_MTA_RE.match(q.strip()))

def _is_accession(q: str) -> bool:
    return _is_msa(q) or _is_mta(q)

# ── tsquery builder ───────────────────────────────────────────────────────────

def _build_tsquery(q: str) -> str:
    """
    'aflatoxin nigeria maize'  →  'aflatoxin:* & nigeria:* & maize:*'
    Filters out stopwords/short tokens before building.
    """
    tokens = [t.strip() for t in q.split() if len(t.strip()) >= 2]
    if not tokens:
        return q.strip() + ":*"
    return " & ".join(f"{t}:*" for t in tokens)

# ── Empty bucket helper ───────────────────────────────────────────────────────

def _empty(limit: int, offset: int) -> PaginatedResponse[SearchResultItem]:
    return PaginatedResponse[SearchResultItem](
        count=0, total=0, limit=limit, offset=offset, data=[]
    )

# =============================================================================
# Accession lookup
# =============================================================================

async def lookup_accession(db: AsyncSession, code: str) -> Optional[dict]:
    """Exact match, then trigram fuzzy fallback. Returns serialised item or None."""
    code = code.strip()

    if _is_msa(code):
        row = await db.scalar(
            select(Study).where(
                Study.msa_number == code,
                Study.status     == RecordStatus.approved,
                (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
            )
        )
        if not row:
            row = await db.scalar(
                select(Study)
                .where(
                    Study.status == RecordStatus.approved,
                    (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
                    func.similarity(Study.msa_number, code) > 0.3,
                )
                .order_by(func.similarity(Study.msa_number, code).desc())
                .limit(1)
            )
        return _study_to_item(row) if row else None

    if _is_mta(code):
        row = await db.scalar(
            select(Sample)
            .join(Study, Study.id == Sample.study_id)
            .where(
                Sample.accession_number == code,
                Study.status            == RecordStatus.approved,
                (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
            )
        )
        if not row:
            row = await db.scalar(
                select(Sample)
                .join(Study, Study.id == Sample.study_id)
                .where(
                    Study.status == RecordStatus.approved,
                    (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
                    func.similarity(Sample.accession_number, code) > 0.3,
                )
                .order_by(func.similarity(Sample.accession_number, code).desc())
                .limit(1)
            )
        if row:
            study = await db.get(Study, row.study_id)
            return _sample_to_item(row, study)

    return None

# =============================================================================
# Federated full-text search
# =============================================================================

async def federated_search(
    db:           AsyncSession,
    q:            str,
    limit:        int = 20,
    offset:       int = 0,
    entity_type:  Optional[str] = None,
    country_iso2: Optional[str] = None,
    year_from:    Optional[int] = None,
    year_to:      Optional[int] = None,
) -> FederatedSearchResponse:
    try:
        return await _search_via_mv(
            db, q, limit, offset, entity_type, country_iso2, year_from, year_to
        )
    except ProgrammingError as exc:
        # mv_search_index doesn't exist yet (migration pending)
        if "mv_search_index" in str(exc):
            logger.warning("mv_search_index not found — falling back to direct table search")
            await db.rollback()
            return await _search_fallback(db, q, limit, offset, entity_type)
        raise


async def _search_via_mv(
    db:           AsyncSession,
    q:            str,
    limit:        int,
    offset:       int,
    entity_type:  Optional[str],
    country_iso2: Optional[str],
    year_from:    Optional[int],
    year_to:      Optional[int],
) -> FederatedSearchResponse:
    tsq = _build_tsquery(q)

    base = (
        select(MvSearchIndex)
        .where(text("search_vector @@ to_tsquery('english', :q)").bindparams(q=tsq))
    )
    if country_iso2:
        base = base.where(MvSearchIndex.country_iso2 == country_iso2.upper())
    if year_from:
        base = base.where(MvSearchIndex.publication_year >= year_from)
    if year_to:
        base = base.where(MvSearchIndex.publication_year <= year_to)

    rank = text("ts_rank(search_vector, to_tsquery('english', :q))").bindparams(q=tsq)

    studies_out     = _empty(limit, offset)
    occurrences_out = _empty(limit, offset)

    if entity_type in (None, "study"):
        sq = base.where(MvSearchIndex.entity_type == "study")
        total = await db.scalar(select(func.count()).select_from(sq.subquery())) or 0
        rows  = await db.scalars(sq.order_by(rank.desc()).limit(limit).offset(offset))
        studies_out = PaginatedResponse[SearchResultItem](
            count=len(items := [_mv_to_item(r) for r in rows.all()]),
            total=total, limit=limit, offset=offset, data=items,
        )

    if entity_type in (None, "occurrence"):
        oq = base.where(MvSearchIndex.entity_type == "occurrence")
        total = await db.scalar(select(func.count()).select_from(oq.subquery())) or 0
        rows  = await db.scalars(oq.order_by(rank.desc()).limit(limit).offset(offset))
        occurrences_out = PaginatedResponse[SearchResultItem](
            count=len(items := [_mv_to_item(r) for r in rows.all()]),
            total=total, limit=limit, offset=offset, data=items,
        )

    return FederatedSearchResponse(query=q, studies=studies_out, occurrences=occurrences_out)


async def _search_fallback(
    db:          AsyncSession,
    q:           str,
    limit:       int,
    offset:      int,
    entity_type: Optional[str],
) -> FederatedSearchResponse:
    """
    Direct ILIKE search against studies.title when mv_search_index is missing.
    Much slower, but keeps the endpoint alive during migration.
    """
    pattern = f"%{q}%"
    studies_out     = _empty(limit, offset)
    occurrences_out = _empty(limit, offset)

    if entity_type in (None, "study"):
        base = select(Study).where(
            Study.title.ilike(pattern),
            Study.status == RecordStatus.approved,
            (Study.is_embargoed.is_(False)) | (Study.embargo_until <= func.now()),
        )
        total = await db.scalar(select(func.count()).select_from(base.subquery())) or 0
        rows  = await db.scalars(base.order_by(Study.year.desc()).limit(limit).offset(offset))
        items = [_study_to_item(r) for r in rows.all()]
        studies_out = PaginatedResponse[SearchResultItem](
            count=len(items), total=total, limit=limit, offset=offset, data=items,
        )

    return FederatedSearchResponse(query=q, studies=studies_out, occurrences=occurrences_out)

# =============================================================================
# Autocomplete
# =============================================================================

async def autocomplete(
    db:       AsyncSession,
    q:        str,
    limit:    int = 8,
    category: Optional[str] = None,
) -> SuggestResponse:
    q_clean   = q.strip().lower()
    cache_key = _SUGGEST_KEY.format(cat=category or "all", q=q_clean)

    cached = await _cache_get(cache_key)
    if cached is not None:
        return SuggestResponse(query=q, results=cached)

    try:
        stmt = (
            select(MvAutocomplete)
            .where(func.similarity(func.lower(MvAutocomplete.label), q_clean) > 0.15)
            .order_by(func.similarity(func.lower(MvAutocomplete.label), q_clean).desc())
            .limit(limit)
        )
        if category:
            stmt = stmt.where(MvAutocomplete.category == category)

        rows  = await db.scalars(stmt)
        items = [SuggestItem(category=r.category, label=r.label, sublabel=r.sublabel)
                 for r in rows.all()]
    except ProgrammingError:
        await db.rollback()
        items = []

    await _cache_set(cache_key, items, settings.REDIS_TTL_SHORT)
    return SuggestResponse(query=q, results=items)

# =============================================================================
# Materialised view refresh
# =============================================================================

async def refresh_search_index(db: AsyncSession) -> None:
    try:
        await db.execute(text("REFRESH MATERIALIZED VIEW CONCURRENTLY mv_search_index"))
        await db.execute(text("REFRESH MATERIALIZED VIEW CONCURRENTLY mv_autocomplete"))
        await db.commit()
        logger.info("search_index.refreshed")
    except Exception as exc:
        logger.error("search_index.refresh_failed: %s", exc)

# =============================================================================
# Serialisation helpers
# =============================================================================

def _mv_to_item(row: MvSearchIndex) -> SearchResultItem:
    return SearchResultItem(
        entity_type        = row.entity_type,
        entity_id          = row.entity_id,
        accession          = row.accession,
        display_title      = row.display_title,
        doi                = row.doi,
        publication_year   = row.publication_year,
        quality_tier       = row.quality_tier,
        final_score        = row.final_score,
        country_iso2       = row.country_iso2,
        country_name       = row.country_name,
        mycotoxin_name     = row.mycotoxin_name,
        mycotoxin_abbr     = row.mycotoxin_abbr,
        commodity_name     = row.commodity_name,
        commodity_category = row.commodity_category,
    )

def _study_to_item(study: Study) -> SearchResultItem:
    return SearchResultItem(
        entity_type=       "study",
        entity_id=         str(study.id),
        accession=         study.msa_number,
        display_title=     study.title,
        doi=               study.doi,
        publication_year=  study.year,
        quality_tier=      study.quality_tier,
        final_score=       study.final_score,
        country_iso2=      None,
        country_name=      None,
        mycotoxin_name=    None,
        mycotoxin_abbr=    None,
        commodity_name=    None,
        commodity_category=None,
    )

def _sample_to_item(sample: Sample, study: Optional[Study]) -> SearchResultItem:
    return SearchResultItem(
        entity_type=       "occurrence",
        entity_id=         str(sample.id),
        accession=         sample.accession_number,
        display_title=     None,
        doi=               study.doi   if study else None,
        publication_year=  study.year  if study else None,
        quality_tier=      study.quality_tier if study else None,
        final_score=       study.final_score  if study else None,
        country_iso2=      None,
        country_name=      None,
        mycotoxin_name=    None,
        mycotoxin_abbr=    None,
        commodity_name=    None,
        commodity_category=None,
    )

# =============================================================================
# Redis helpers (fail-safe: cache miss on any error)
# =============================================================================

async def _cache_get(key: str) -> Optional[list[SuggestItem]]:
    try:
        from app.cache import redis_client
        raw = await redis_client.get(key)
        if raw:
            return [SuggestItem(**i) for i in json.loads(raw)]
    except Exception as exc:
        logger.debug("cache.get failed: %s", exc)
    return None

async def _cache_set(key: str, items: list[SuggestItem], ttl: int) -> None:
    try:
        from app.cache import redis_client
        await redis_client.setex(key, ttl, json.dumps([i.model_dump() for i in items]))
    except Exception as exc:
        logger.debug("cache.set failed: %s", exc)


def refresh_search_index_sync() -> None:
    """Thread-safe wrapper for use with FastAPI BackgroundTasks."""
    import asyncio
    from app.database_async import AsyncSessionLocal

    async def _run() -> None:
        async with AsyncSessionLocal() as db:
            await refresh_search_index(db)

    asyncio.run(_run())