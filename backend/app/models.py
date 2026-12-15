"""
MycoToxAtlas — SQLAlchemy models
All enums use create_type=False (types pre-created in BOOTSTRAP_STANDALONE.sql)
"""
import uuid
import enum
from sqlalchemy import (
    Column, String, Text, Integer, SmallInteger, Boolean, Numeric,
    DateTime, Date, ARRAY, ForeignKey, UniqueConstraint, BigInteger
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID, JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from sqlalchemy import Enum as PgEnum
from app.database import Base
from settings import settings




def pg_enum(enum_class, name):
    return PgEnum(enum_class, name=name, create_type=False)


def uuid4():
    return str(uuid.uuid4())


# ── Enums ─────────────────────────────────────────────────────────────────

class UserRole(str, enum.Enum):
    public      = "public"
    researcher  = "researcher"
    reviewer    = "reviewer"
    admin       = "admin"
    superadmin  = "superadmin"

class SourceType(str, enum.Enum):
    peer_reviewed     = "peer_reviewed"
    grey_literature   = "grey_literature"
    thesis            = "thesis"
    conference        = "conference"
    direct_submission = "direct_submission"
    government_report = "government_report"

class RecordStatus(str, enum.Enum):
    draft        = "draft"
    pending      = "pending"
    under_review = "under_review"   # used as in_review (assigned to reviewers)
    adjudication = "adjudication"   # variance > 20 pts between reviewers
    approved     = "approved"
    rejected     = "rejected"
    flagged      = "flagged"

class QualityTier(str, enum.Enum):
    acceptable   = "acceptable"    # 60–79
    high_quality = "high_quality"  # 80–89
    gold         = "gold"          # 90–100

 
class MilestoneType(str, enum.Enum):
    study_submitted   = "study_submitted"
    study_approved    = "study_approved"
    study_gold        = "study_gold"
    study_high_quality= "study_high_quality"
    studies_count     = "studies_count"
    samples_contributed="samples_contributed"
    reviews_completed = "reviews_completed"
    leaderboard_top10 = "leaderboard_top10"
    streak_monthly    = "streak_monthly"
 

class FoodChainStage(str, enum.Enum):
    pre_harvest       = "pre_harvest"
    at_harvest        = "at_harvest"
    post_harvest_farm = "post_harvest_farm"
    storage           = "storage"
    processing        = "processing"
    wholesale         = "wholesale"
    retail            = "retail"
    consumer          = "consumer"
    animal_feed       = "animal_feed"
    other             = "other"

class GeoPrecision(str, enum.Enum):
    exact_gps       = "exact_gps"
    village         = "village"
    district        = "district"
    region          = "region"
    country_centroid= "country_centroid"

class Season(str, enum.Enum):
    dry          = "dry"
    wet          = "wet"
    harvest      = "harvest"
    post_harvest = "post_harvest"
    unknown      = "unknown"

class ProdSystem(str, enum.Enum):
    subsistence  = "subsistence"
    smallholder  = "smallholder"
    commercial   = "commercial"
    unknown      = "unknown"

class StorageType(str, enum.Enum):
    open_sack          = "open_sack"
    hermetic_bag       = "hermetic_bag"
    metal_silo         = "metal_silo"
    warehouse          = "warehouse"
    traditional_granary= "traditional_granary"
    refrigerated       = "refrigerated"
    none               = "none"
    unknown            = "unknown"
    other              = "other"

class ConcUnit(str, enum.Enum):
    ug_per_kg = "ug_per_kg"
    mg_per_kg = "mg_per_kg"
    ng_per_g  = "ng_per_g"
    ng_per_ml = "ng_per_ml"
    ug_per_L  = "ug_per_L"

class LimitType(str, enum.Enum):
    human_food    = "human_food"
    animal_feed   = "animal_feed"
    infant_formula= "infant_formula"
    processed_food= "processed_food"
    raw_commodity = "raw_commodity"

class PopGroup(str, enum.Enum):
    general            = "general"
    infants            = "infants"
    young_children     = "young_children"
    immunocompromised  = "immunocompromised"


# ── Reference tables ───────────────────────────────────────────────────────

class RefCountry(Base):
    __tablename__ = "ref_countries"
    id        = Column(Integer, primary_key=True)
    name      = Column(String, nullable=False, unique=True)
    iso2      = Column(String(2), nullable=False, unique=True)
    iso3      = Column(String(3), nullable=False, unique=True)
    un_region = Column(String)
    au_region = Column(String)
    is_african= Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)


class RefToxin(Base):
    __tablename__ = "ref_toxins"
    id                  = Column(Integer, primary_key=True)
    name                = Column(String, nullable=False, unique=True)
    abbreviation        = Column(String, nullable=False, unique=True)
    group_name          = Column(String)
    producing_fungi     = Column(ARRAY(String))
    cas_number          = Column(String)
    iarc_classification = Column(String)
    is_active           = Column(Boolean, nullable=False, default=True)


class RefCommodity(Base):
    __tablename__ = "ref_commodities"
    id       = Column(Integer, primary_key=True)
    name     = Column(String, nullable=False, unique=True)
    category = Column(String, nullable=False)
    codex_code = Column(String)
    is_active  = Column(Boolean, nullable=False, default=True)


class RefMethod(Base):
    __tablename__ = "ref_methods"
    id              = Column(Integer, primary_key=True)
    name            = Column(String, nullable=False, unique=True)
    abbreviation    = Column(String, nullable=False, unique=True)
    category        = Column(String, nullable=False)
    confidence_tier = Column(SmallInteger, nullable=False)


# ── Core tables ────────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"
    id            = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    email         = Column(String, nullable=True, unique=True)
    password_hash = Column(String, nullable=True)
    role          = Column(pg_enum(UserRole, "user_role"), nullable=False, default=UserRole.researcher)
    full_name     = Column(String, nullable=False)
    institution   = Column(String)
    country_id    = Column(Integer, ForeignKey("ref_countries.id", ondelete="SET NULL"))
    orcid_id      = Column(String)
    orcid_access_token = Column(String)
    orcid_linked_at    = Column(DateTime(timezone=True))
    bio           = Column(Text)
    is_verified   = Column(Boolean, nullable=False, default=False)
    verified_at   = Column(DateTime(timezone=True))
    is_active     = Column(Boolean, nullable=False, default=True)
    newsletter_opt_in = Column(Boolean, nullable=False, default=False)
    show_on_leaderboard = Column(Boolean, nullable=False, default=False)
    accepted_terms_at = Column(DateTime(timezone=True))
    verification_token_hash = Column(String)
    verification_sent_at = Column(DateTime(timezone=True))
    password_reset_token_hash = Column(String)
    password_reset_sent_at = Column(DateTime(timezone=True))
    password_reset_expires_at = Column(DateTime(timezone=True))
    created_at    = Column(DateTime(timezone=True), server_default=func.now())
    updated_at    = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    last_login_at = Column(DateTime(timezone=True))

    studies         = relationship("Study", back_populates="submitted_by_user",
                                   foreign_keys="Study.submitted_by")
    reviewed_studies= relationship("Study", back_populates="reviewed_by_user",
                                   foreign_keys="Study.reviewed_by")


class AccessionCounter(Base):
    __tablename__ = "accession_counters"
    id           = Column(Integer, primary_key=True, autoincrement=True)
    country_iso2 = Column(String(2), nullable=False)
    year_month   = Column(String(6), nullable=False)
    last_seq     = Column(Integer, nullable=False, default=0)
    __table_args__ = (
        UniqueConstraint("country_iso2", "year_month", name="uq_accession_counter"),
    )


class MsaCounter(Base):
    """Global annual sequence for MSA study archive numbers."""
    __tablename__ = "msa_counters"
    id       = Column(Integer, primary_key=True, autoincrement=True)
    year     = Column(String(4), nullable=False, unique=True)
    last_seq = Column(Integer, nullable=False, default=0)


class Study(Base):
    __tablename__ = "studies"
    id               = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    submitted_by     = Column(PG_UUID(as_uuid=False), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    reviewed_by      = Column(PG_UUID(as_uuid=False), ForeignKey("users.id", ondelete="SET NULL"))
    source_type      = Column(pg_enum(SourceType, "source_type"), nullable=False)
    status           = Column(pg_enum(RecordStatus, "record_status"), nullable=False, default=RecordStatus.draft)
    title            = Column(String, nullable=False)
    authors          = Column(ARRAY(String))
    doi              = Column(String, unique=True)
    journal          = Column(String)
    year             = Column(SmallInteger)
    pdf_file_path       = Column(String)
    n_samples_declared  = Column(SmallInteger)
    result_type         = Column(String)          # 'individual' | 'aggregated'
    msa_number          = Column(String, unique=True, index=True)
    confidence_score    = Column(SmallInteger)   # legacy 1–5; kept for backward compat
    reviewer_notes   = Column(Text)
    is_embargoed     = Column(Boolean, nullable=False, default=False)
    embargo_until    = Column(DateTime(timezone=True))
    embargo_reason   = Column(Text)
    embargo_created_at = Column(DateTime(timezone=True))
    embargo_updated_at = Column(DateTime(timezone=True))
    # ── v2.0 review fields ────────────────────────────────────────────────
    final_score      = Column(Numeric(5, 2))     # average of all reviewer total_scores
    quality_tier     = Column(pg_enum(QualityTier, "quality_tier"))
    review_count     = Column(Integer, nullable=False, default=0)
    score_variance   = Column(Numeric(5, 2))     # abs diff between reviewer scores; >20 → adjudication
    # ─────────────────────────────────────────────────────────────────────
    created_at       = Column(DateTime(timezone=True), server_default=func.now())
    updated_at       = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    reviewed_at      = Column(DateTime(timezone=True))

    submitted_by_user = relationship("User", back_populates="studies",
                                      foreign_keys=[submitted_by])
    reviewed_by_user  = relationship("User", back_populates="reviewed_studies",
                                      foreign_keys=[reviewed_by])
    samples = relationship("Sample", back_populates="study", cascade="all, delete-orphan")
    reviews = relationship("StudyReview", back_populates="study", cascade="all, delete-orphan")

    def is_publicly_visible(self, current_user=None) -> bool:
        from datetime import datetime, timezone

        if self.status != RecordStatus.approved:
            return False
        if not self.is_embargoed:
            return True
        if self.embargo_until and self.embargo_until <= datetime.now(timezone.utc):
            return True
        if current_user is None:
            return False
        role = getattr(current_user, "role", None)
        if role in [UserRole.admin, UserRole.superadmin]:
            return True
        return str(self.submitted_by) == str(getattr(current_user, "id", ""))

    @property
    def embargo_active(self) -> bool:
        from datetime import datetime, timezone
        return bool(self.is_embargoed and self.embargo_until and self.embargo_until > datetime.now(timezone.utc))


class StudyEmbargoAudit(Base):
    """Append-only audit trail for embargo lifecycle changes."""
    __tablename__ = "study_embargo_audit"

    id = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    study_id = Column(PG_UUID(as_uuid=False), ForeignKey("studies.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id = Column(PG_UUID(as_uuid=False), ForeignKey("users.id", ondelete="SET NULL"))
    action = Column(String(20), nullable=False)  # created | modified | removed
    previous_state = Column(JSONB)
    new_state = Column(JSONB)
    reason = Column(Text)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    study = relationship("Study", foreign_keys=[study_id])
    actor = relationship("User", foreign_keys=[actor_id])


class StudyReview(Base):
    """One scored checklist submission per reviewer per study."""
    __tablename__ = "study_reviews"
    id           = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    study_id     = Column(PG_UUID(as_uuid=False), ForeignKey("studies.id", ondelete="CASCADE"), nullable=False)
    reviewer_id  = Column(PG_UUID(as_uuid=False), ForeignKey("users.id",   ondelete="RESTRICT"), nullable=False)
    total_score  = Column(Numeric(5, 2), nullable=False)
    layer_scores = Column(JSONB, nullable=False)   # {layer_a, layer_b, layer_c, layer_d, layer_e}
    penalties    = Column(JSONB, nullable=False, default={})
    checklist    = Column(JSONB, nullable=False)
    flags        = Column(ARRAY(String), nullable=False, default=[])
    notes        = Column(Text)
    submitted_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("study_id", "reviewer_id", name="uq_one_review_per_reviewer"),
    )

    study    = relationship("Study", back_populates="reviews")
    reviewer = relationship("User", foreign_keys=[reviewer_id])


class UserMilestone(Base):
    """One row per (user, milestone_type, milestone_value) threshold achieved."""
    __tablename__ = "user_milestones"
 
    id              = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    user_id         = Column(PG_UUID(as_uuid=False), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    milestone_type  = Column(pg_enum(MilestoneType, "milestone_type"), nullable=False)
    milestone_value = Column(Integer, nullable=False, default=1)
    study_id        = Column(PG_UUID(as_uuid=False), ForeignKey("studies.id", ondelete="SET NULL"), nullable=True)
    achieved_at     = Column(DateTime(timezone=True), server_default=func.now())
    notified_inapp  = Column(Boolean, nullable=False, default=False)
    notified_email  = Column(Boolean, nullable=False, default=False)
    email_sent_at   = Column(DateTime(timezone=True), nullable=True)
 
    __table_args__ = (
        UniqueConstraint("user_id", "milestone_type", "milestone_value", name="uq_user_milestone"),
    )
 
    user  = relationship("User",  foreign_keys=[user_id])
    study = relationship("Study", foreign_keys=[study_id])
 
class Sample(Base):
    __tablename__ = "samples"
    id                   = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    study_id             = Column(PG_UUID(as_uuid=False), ForeignKey("studies.id", ondelete="CASCADE"), nullable=False)
    commodity_id         = Column(Integer, ForeignKey("ref_commodities.id", ondelete="RESTRICT"), nullable=False)
    commodity_detail     = Column(String)
    country_id           = Column(Integer, ForeignKey("ref_countries.id", ondelete="RESTRICT"), nullable=False)
    region               = Column(String)
    district             = Column(String)
    latitude             = Column(Numeric(9, 6))
    longitude            = Column(Numeric(9, 6))
    geo_precision        = Column(pg_enum(GeoPrecision, "geo_precision"))
    collection_date      = Column(Date)
    collection_year      = Column(SmallInteger)
    collection_season    = Column(pg_enum(Season, "season"))
    planting_date        = Column(Date)
    harvest_date         = Column(Date)
    post_harvest_processing = Column(Text)
    food_chain_stage     = Column(pg_enum(FoodChainStage, "food_chain_stage"), nullable=False)
    food_chain_stage_other = Column(String)
    is_composite         = Column(Boolean, nullable=False, default=False)
    n_units_composited   = Column(Integer)
    sample_weight_g      = Column(Numeric(10, 2))
    crop_variety         = Column(String)
    production_system    = Column(pg_enum(ProdSystem, "prod_system"))
    storage_type         = Column(pg_enum(StorageType, "storage_type"))
    storage_type_other   = Column(String)
    storage_duration_days= Column(Integer)
    moisture_content_pct = Column(Numeric(5, 2))
    water_activity       = Column(Numeric(4, 3))
    mean_temp_c          = Column(Numeric(5, 2))
    mean_humidity_pct    = Column(Numeric(5, 2))
    fungal_species       = Column(ARRAY(String))
    ncbi_accessions      = Column(ARRAY(String))
    irrigation_used      = Column(Boolean)
    accession_number     = Column(String, unique=True, index=True)
    notes                = Column(Text)
    created_at           = Column(DateTime(timezone=True), server_default=func.now())
    updated_at           = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    study    = relationship("Study", back_populates="samples")
    analyses = relationship("Analysis", back_populates="sample", cascade="all, delete-orphan")


class Analysis(Base):
    __tablename__ = "analyses"
    id                 = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    sample_id          = Column(PG_UUID(as_uuid=False), ForeignKey("samples.id", ondelete="CASCADE"), nullable=False)
    method_id          = Column(Integer, ForeignKey("ref_methods.id", ondelete="RESTRICT"), nullable=False)
    method_other       = Column(String)
    laboratory_name    = Column(String)
    lab_country_id     = Column(Integer, ForeignKey("ref_countries.id", ondelete="SET NULL"))
    is_accredited      = Column(Boolean)
    accreditation_body = Column(String)
    extraction_solvent = Column(String)
    cleanup_method     = Column(String)
    crm_used           = Column(Boolean)
    crm_name           = Column(String)
    recovery_pct       = Column(Numeric(5, 2))
    analysis_year      = Column(SmallInteger)
    notes              = Column(Text)
    created_at         = Column(DateTime(timezone=True), server_default=func.now())
    updated_at         = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    sample  = relationship("Sample", back_populates="analyses")
    results = relationship("Result", back_populates="analysis", cascade="all, delete-orphan")


class Result(Base):
    __tablename__ = "results"
    id                     = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    analysis_id            = Column(PG_UUID(as_uuid=False), ForeignKey("analyses.id", ondelete="CASCADE"), nullable=False)
    toxin_id               = Column(Integer, ForeignKey("ref_toxins.id", ondelete="RESTRICT"), nullable=False)
    n_samples_tested       = Column(Integer)
    n_samples_positive     = Column(Integer)
    pct_positive           = Column(Numeric(5, 2))
    concentration_mean     = Column(Numeric(12, 4))
    concentration_median   = Column(Numeric(12, 4))
    concentration_min      = Column(Numeric(12, 4))
    concentration_max      = Column(Numeric(12, 4))
    concentration_sd       = Column(Numeric(12, 4))
    lod                    = Column(Numeric(10, 4))
    loq                    = Column(Numeric(10, 4))
    unit                   = Column(pg_enum(ConcUnit, "conc_unit"), nullable=False, default=ConcUnit.ug_per_kg)
    below_lod_stored_as    = Column(String, nullable=False, default="zero")
    exceeds_national_limit = Column(Boolean)
    exceeds_codex_limit    = Column(Boolean)
    created_at             = Column(DateTime(timezone=True), server_default=func.now())
    updated_at             = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        UniqueConstraint("analysis_id", "toxin_id", name="uq_results_analysis_toxin"),
    )
    analysis = relationship("Analysis", back_populates="results")


class RegulatoryLimit(Base):
    __tablename__ = "regulatory_limits"
    id               = Column(Integer, primary_key=True, autoincrement=True)
    country_id       = Column(Integer, ForeignKey("ref_countries.id", ondelete="CASCADE"))
    toxin_id         = Column(Integer, ForeignKey("ref_toxins.id", ondelete="CASCADE"), nullable=False)
    commodity_id     = Column(Integer, ForeignKey("ref_commodities.id", ondelete="CASCADE"))
    limit_type       = Column(pg_enum(LimitType, "limit_type"), nullable=False)
    population_group = Column(pg_enum(PopGroup, "pop_group"), nullable=False, default=PopGroup.general)
    limit_value      = Column(Numeric(10, 2), nullable=False)
    unit             = Column(pg_enum(ConcUnit, "conc_unit"), nullable=False, default=ConcUnit.ug_per_kg)
    is_codex         = Column(Boolean, nullable=False, default=False)
    source_document  = Column(String)
    effective_date   = Column(Date)
    notes            = Column(Text)
    last_updated     = Column(Date)


class Newsletter(Base):
    __tablename__ = "newsletters"
    id            = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    title         = Column(String, nullable=False)
    summary       = Column(Text, nullable=False)
    body_html     = Column(Text, nullable=False)
    author_id     = Column(PG_UUID(as_uuid=False), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    is_published  = Column(Boolean, nullable=False, default=False)
    published_at  = Column(DateTime(timezone=True))
    email_sent    = Column(Boolean, nullable=False, default=False)
    email_sent_at = Column(DateTime(timezone=True))
    created_at    = Column(DateTime(timezone=True), server_default=func.now())
    updated_at    = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    author = relationship("User", foreign_keys=[author_id])




class UserScore(Base):
    __tablename__ = "user_scores"

    user_id = Column(PG_UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), primary_key=True)
    period = Column(Text, primary_key=True, default="all")

    total_score = Column(Integer, nullable=False, default=0)
    approved_studies = Column(Integer, nullable=False, default=0)
    total_samples = Column(Integer, nullable=False, default=0)
    total_results = Column(Integer, nullable=False, default=0)

    completeness_sum = Column(Integer, nullable=False, default=0)

    avg_completeness = Column(Integer, nullable=False, default=0)

    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# =============================================================================
# MycotoxAtlas — Public API Models
# Append these classes to the bottom of models.py
# =============================================================================




# ── Enums ─────────────────────────────────────────────────────────────────────

class ApiKeyTier(str, enum.Enum):
    researcher    = "researcher"
    institutional = "institutional"


class ApiKeyStatus(str, enum.Enum):
    active  = "active"
    expired = "expired"
    revoked = "revoked"


class SubscriptionStatus(str, enum.Enum):
    active    = "active"
    expired   = "expired"
    cancelled = "cancelled"
    pending   = "pending"


# ── ApiKey ────────────────────────────────────────────────────────────────────

class ApiKey(Base):
    __tablename__ = "api_keys"

    id           = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    key_hash     = Column(Text, nullable=False, unique=True)
    key_prefix   = Column(String(16), nullable=False)
    tier         = Column(pg_enum(ApiKeyTier, "api_key_tier"),     nullable=False)
    status       = Column(pg_enum(ApiKeyStatus, "api_key_status"), nullable=False,
                          default=ApiKeyStatus.active)

    email        = Column(String(320), nullable=False)
    organisation = Column(Text)

    created_at     = Column(DateTime(timezone=True), server_default=func.now())
    expires_at     = Column(DateTime(timezone=True), nullable=False)
    last_used_at   = Column(DateTime(timezone=True))
    revoked_at     = Column(DateTime(timezone=True))
    revoke_reason  = Column(Text)
    total_requests = Column(BigInteger, nullable=False, default=0)

    selar_order_id = Column(Text, nullable=False, unique=True)

    subscriptions = relationship(
        "ApiSubscription", back_populates="api_key", cascade="all, delete-orphan"
    )
    request_logs  = relationship(
        "ApiRequestLog", back_populates="api_key", cascade="all, delete-orphan"
    )

    # ── helpers ───────────────────────────────────────────────────────────────

    @property
    def is_active(self) -> bool:
        from datetime import datetime, timezone
        return (
            self.status == ApiKeyStatus.active
            and self.expires_at > datetime.now(timezone.utc)
        )

    @property
    def rate_limit(self) -> int:
        """Requests per minute allowed for this key's tier."""
        from backend.settings import settings
        return {
            ApiKeyTier.researcher:    settings.RATE_LIMIT_RESEARCHER,
            ApiKeyTier.institutional: settings.RATE_LIMIT_INSTITUTIONAL,
        }[self.tier]


# ── ApiSubscription ───────────────────────────────────────────────────────────

class ApiSubscription(Base):
    __tablename__ = "api_subscriptions"

    id               = Column(PG_UUID(as_uuid=False), primary_key=True, default=uuid4)
    api_key_id       = Column(
        PG_UUID(as_uuid=False),
        ForeignKey("api_keys.id", ondelete="CASCADE"),
        nullable=False,
    )

    selar_order_id   = Column(Text, nullable=False)
    selar_product_id = Column(Text, nullable=False)
    amount_paid      = Column(Numeric(10, 2), nullable=False)
    currency         = Column(String(3), nullable=False, default="NGN")
    paid_at          = Column(DateTime(timezone=True), nullable=False)

    period_start     = Column(DateTime(timezone=True), nullable=False)
    period_end       = Column(DateTime(timezone=True), nullable=False)

    status           = Column(
        pg_enum(SubscriptionStatus, "subscription_status"),
        nullable=False,
        default=SubscriptionStatus.active,
    )

    webhook_payload  = Column(JSONB, nullable=False)
    created_at       = Column(DateTime(timezone=True), server_default=func.now())

    api_key = relationship("ApiKey", back_populates="subscriptions")


# ── ApiRequestLog ─────────────────────────────────────────────────────────────

class ApiRequestLog(Base):
    __tablename__ = "api_request_log"

    id          = Column(BigInteger, primary_key=True, autoincrement=True)
    api_key_id  = Column(
        PG_UUID(as_uuid=False),
        ForeignKey("api_keys.id", ondelete="SET NULL"),
        nullable=True,   # NULL = unauthenticated public request
    )
    endpoint    = Column(String(200), nullable=False)
    method      = Column(String(10),  nullable=False, default="GET")
    status_code = Column(SmallInteger, nullable=False)
    response_ms = Column(Integer)
    ip_hash     = Column(String(64))   # SHA-256 of remote IP
    query_params= Column(Text)
    logged_at   = Column(DateTime(timezone=True), server_default=func.now())

    api_key = relationship("ApiKey", back_populates="request_logs")


# ── SearchIndex (mapped to materialised view — read-only) ─────────────────────
# SQLAlchemy can map to a view; we mark it non-creatable.

class MvSearchIndex(Base):
    """
    Read-only ORM mapping to the mv_search_index materialised view.
    Never write to this — it is maintained by PostgreSQL.
    """
    __tablename__  = "mv_search_index"
    __table_args__ = {"info": {"is_view": True}}

    # Composite PK mirrors the unique index (entity_type, entity_id)
    entity_type      = Column(String, primary_key=True)
    entity_id        = Column(String, primary_key=True)

    accession        = Column(String)
    display_title    = Column(Text)
    doi              = Column(String)
    publication_year = Column(SmallInteger)
    source_type      = Column(String)
    quality_tier     = Column(String)
    final_score      = Column(Numeric(5, 2))
    mta_number       = Column(String)
    country_iso2     = Column(String)
    country_name     = Column(String)
    mycotoxin_name   = Column(String)
    mycotoxin_abbr   = Column(String)
    commodity_name   = Column(String)
    commodity_category = Column(String)
    # search_vector is tsvector — not mapped; queried raw in search_service


class MvAutocomplete(Base):
    """
    Read-only ORM mapping to the mv_autocomplete materialised view.
    """
    __tablename__  = "mv_autocomplete"
    __table_args__ = {"info": {"is_view": True}}

    # No natural PK on this view — use a composite
    category = Column(String, primary_key=True)
    label    = Column(String, primary_key=True)
    sublabel = Column(String)
