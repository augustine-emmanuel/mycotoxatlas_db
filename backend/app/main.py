"""
MycoToxAtlas FastAPI application entry point.

The backend now lives under ``backend/app`` while the static client sits at
the project root in ``frontend``.
"""

import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from app.models import Analysis, RecordStatus, Result, Sample, Study
from app.security import RateLimitMiddleware, SecurityHeadersMiddleware

# ── Existing internal routers ─────────────────────────────────────────────────
from app.routers import (
    analyses,
    auth,
    homepage_content,
    leaderboard,
    newsletters,
    references,
    regulatory_limits,
    results,
    samples,
    studies,
    users,
    contact
)
from app.routers.medium import router as medium_router
from app.routers.auth_orcid import router as orcid_router

# ── Public API v1 routers ─────────────────────────────────────────────────────
from app.routers.v1 import studies  as v1_studies
from app.routers.v1 import occurrences as v1_occurrences
from app.routers.v1 import search   as v1_search
from app.routers.v1 import export   as v1_export
from app.routers.v1 import webhooks as v1_webhooks

# ── Public API middleware ─────────────────────────────────────────────────────
from app.middleware import ApiKeyMiddleware, PublicApiRateLimitMiddleware


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title       = "MycotoxAtlas API",
    version     = "1.0",
    description = (
        "MycotoxAtlas — Pan-African mycotoxin occurrence database.\n\n"
        "**Internal endpoints** (`/api/v1/auth`, `/api/v1/studies`, etc.) "
        "require JWT authentication.\n\n"
        "**Public API endpoints** (`/api/v1/public/*`) are open to external "
        "researchers and developers. An API key is required for export endpoints "
        "and higher rate limits. "
        "Subscribe at [mycotoxatlas.org/api-access](https://mycotoxatlas.org/api-access)."
    ),
    redirect_slashes=False,
)

# ── CORS ──────────────────────────────────────────────────────────────────────
_raw_origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000",
)
origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Security & rate limiting ───────────────────────────────────────────────────
# Order matters — Starlette runs middleware in reverse addition order.
# Execution order on a request:
#   1. SecurityHeadersMiddleware   (outermost)
#   2. RateLimitMiddleware         (protects all /api/ routes, IP-based)
#   3. ApiKeyMiddleware            (extracts + validates API key for /api/v1/public/)
#   4. PublicApiRateLimitMiddleware (tier-aware limit, reads state from ApiKeyMiddleware)
#
# Added last → runs first on the request path.

app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware)
app.add_middleware(PublicApiRateLimitMiddleware)   # ← NEW: runs after ApiKeyMiddleware
app.add_middleware(ApiKeyMiddleware)               # ← NEW: runs first on /api/v1/public/


# ── Public stats (existing, keep untouched) ───────────────────────────────────

@app.get("/api/v1/public/stats")
def public_stats():
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        approved  = Study.status == RecordStatus.approved
        studies_n = db.query(Study).filter(approved).count()
        samples_n = (
            db.query(Sample)
            .join(Study, Sample.study_id == Study.id)
            .filter(approved)
            .count()
        )
        results_n = (
            db.query(Result)
            .join(Analysis, Result.analysis_id == Analysis.id)
            .join(Sample, Analysis.sample_id == Sample.id)
            .join(Study, Sample.study_id == Study.id)
            .filter(approved)
            .count()
        )
        countries_n = (
            db.query(Sample.country_id)
            .join(Study, Sample.study_id == Study.id)
            .filter(approved)
            .distinct()
            .count()
        )
        return {
            "studies":   studies_n,
            "samples":   samples_n,
            "results":   results_n,
            "countries": countries_n,
        }
    except Exception as exc:
        logger.error("public_stats DB error: %s", exc)
        return JSONResponse(
            status_code=503,
            content={"detail": "Stats temporarily unavailable"},
        )
    finally:
        db.close()


# ── Internal routers (unchanged) ──────────────────────────────────────────────

app.include_router(auth.router,             prefix="/api/v1/auth")
app.include_router(users.router,            prefix="/api/v1/users")
app.include_router(studies.router,          prefix="/api/v1/studies")
app.include_router(samples.router,          prefix="/api/v1/samples")
app.include_router(analyses.router,         prefix="/api/v1/analyses")
app.include_router(results.router,          prefix="/api/v1/results")
app.include_router(references.router,       prefix="/api/v1/ref")
app.include_router(regulatory_limits.router,prefix="/api/v1/regulatory")
app.include_router(leaderboard.router,      prefix="/api/v1/leaderboard")
app.include_router(newsletters.router,      prefix="/api/v1/newsletters")
app.include_router(homepage_content.router, prefix="/api/v1/homepage-content")
app.include_router(medium_router,           prefix="/api", tags=["medium"])
app.include_router(orcid_router)
app.include_router(contact.router, prefix="/api/v1")

# ── Public API v1 routers ─────────────────────────────────────────────────────
# All mounted under /api/v1/public/ to avoid collision with internal routers.
# Webhooks are separate — no API key auth, HMAC-only.

app.include_router(v1_studies.router,      prefix="/api/v1/public")
app.include_router(v1_occurrences.router,  prefix="/api/v1/public")
app.include_router(v1_search.router,       prefix="/api/v1/public")
app.include_router(v1_export.router,       prefix="/api/v1/public")
app.include_router(v1_webhooks.router,     prefix="/api/v1")


# ── Static frontend (unchanged) ───────────────────────────────────────────────

_ROOT     = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
_FRONTEND = os.path.join(_ROOT, "frontend")
_NO_CACHE = {
    "Cache-Control": "no-store,no-cache,must-revalidate,max-age=0",
    "Pragma":        "no-cache",
    "Expires":       "0",
}

if os.path.isdir(_FRONTEND):
    def _raw(fname, mime):
        async def _handler():
            with open(os.path.join(_FRONTEND, fname), "rb") as fh:
                data = fh.read()
            return Response(content=data, media_type=mime, headers=_NO_CACHE)
        _handler.__name__ = fname.replace(".", "_")
        return _handler

    for _fname, _mime in [
        ("sw.js",                "application/javascript"),
        ("nav.js",               "application/javascript"),
        ("api.js",               "application/javascript"),
        ("styles.css",           "text/css"),
        ("manifest.json",        "application/json"),
        ("js/theme-init.js",     "application/javascript"),
        ("js/public-shell.js",   "application/javascript"),
    ]:
        app.get(f"/{_fname}", include_in_schema=False)(_raw(_fname, _mime))

    app.mount("/", StaticFiles(directory=_FRONTEND, html=True), name="frontend")
