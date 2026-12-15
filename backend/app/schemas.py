"""
MycoToxAtlas — Pydantic v2 schemas
CRITICAL: All response schemas that contain enum fields use:
  - Field typed as `str` (not the enum class)
  - model_config = ConfigDict(from_attributes=True, use_enum_values=True)
This ensures JavaScript receives plain strings, never Python enum objects.
"""
from __future__ import annotations
from pydantic import BaseModel, Field, ConfigDict, EmailStr
from typing import Optional, List, Any, Generic, TypeVar
from datetime import datetime, date
from uuid import UUID
from decimal import Decimal




# ── Auth ──────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    email: str
    password: str

class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8)
    password_confirm: str = Field(..., min_length=8)
    full_name: str
    institution: Optional[str] = None
    country_id: Optional[int] = None
    orcid_id: Optional[str] = None
    accept_terms: bool
    newsletter_opt_in: bool = False
    show_on_leaderboard: bool = False

class TokenRefreshRequest(BaseModel):
    token: str

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    token: str
    password: str = Field(..., min_length=8)
    password_confirm: str = Field(..., min_length=8)

class EmailTokenRequest(BaseModel):
    token: str

class ResendVerificationRequest(BaseModel):
    email: EmailStr


# ── User ──────────────────────────────────────────────────────────────────

class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                  str
    email:               Optional[str]
    full_name:           str
    role:                str
    institution:         Optional[str]
    country_id:          Optional[int]
    orcid_id:            Optional[str]
    bio:                 Optional[str]
    is_active:           bool
    is_verified:         bool
    newsletter_opt_in:   bool = False
    show_on_leaderboard: bool = False
    created_at:          datetime

class UserUpdate(BaseModel):
    full_name:           Optional[str] = None
    institution:         Optional[str] = None
    country_id:          Optional[int] = None
    bio:                 Optional[str] = None
    orcid_id:            Optional[str] = None
    newsletter_opt_in:   Optional[bool] = None
    show_on_leaderboard: Optional[bool] = None


# ── Reference data ────────────────────────────────────────────────────────

class RefCountryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:        int
    name:      str
    iso2:      str
    iso3:      str
    un_region: Optional[str]
    au_region: Optional[str]
    is_african:bool

class RefToxinResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:                  int
    name:                str
    abbreviation:        str
    group_name:          Optional[str]
    producing_fungi:     Optional[List[str]]
    iarc_classification: Optional[str]

class RefCommodityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:       int
    name:     str
    category: str

class RefMethodResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:              int
    name:            str
    abbreviation:    str
    category:        str
    confidence_tier: int


# ── Study ─────────────────────────────────────────────────────────────────

class StudyCreate(BaseModel):
    source_type:        str
    title:              str
    status:             str = "draft"
    authors:            Optional[List[str]] = None
    doi:                Optional[str] = None
    journal:            Optional[str] = None
    year:               Optional[int] = None
    n_samples_declared: Optional[int] = None
    result_type:        Optional[str] = None
    is_embargoed:       bool = False
    embargo_until:      Optional[datetime] = None
    embargo_reason:     Optional[str] = None

class StudyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                  str
    title:               str
    source_type:         str
    status:              str
    submitted_by:        Optional[str] = None   # UUID of submitter; used for client-side ownership checks
    authors:             Optional[List[str]]
    doi:                 Optional[str]
    journal:             Optional[str]
    year:                Optional[int]
    n_samples_declared:  Optional[int]
    result_type:         Optional[str]
    msa_number:          Optional[str]
    confidence_score:    Optional[int]          # legacy 1–5; still returned for old records
    reviewer_notes:      Optional[str]
    is_embargoed:        bool = False
    embargo_until:       Optional[datetime] = None
    embargo_reason:      Optional[str] = None
    # v2.0 review fields
    final_score:         Optional[float] = None
    quality_tier:        Optional[str]   = None
    review_count:        int             = 0
    score_variance:      Optional[float] = None
    reviewed_at:         Optional[datetime]
    created_at:          datetime

class StudySubmitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:     str
    status: str
    title:  str
    milestones_achieved: list[dict] = []

# ── Review submission (v2.0) ──────────────────────────────────────────────────

class StudyReviewSubmit(BaseModel):
    """Reviewer submits their independently scored checklist."""
    layer_a_structure:    int = Field(..., ge=0, le=30)
    layer_b_method:       int = Field(..., ge=0, le=20)
    layer_c_sample:       int = Field(..., ge=0, le=15)
    layer_d_reporting:    int = Field(..., ge=0, le=25)
    layer_e_traceability: int = Field(..., ge=0, le=10)
    penalties:            dict      = {}
    checklist:            dict                     # full checklist state as JSON
    flags:                list[str] = []
    notes:                Optional[str] = None

class StudyReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:           str
    study_id:     str
    reviewer_id:  str
    total_score:  float
    layer_scores: dict
    penalties:    dict
    flags:        list[str]
    notes:        Optional[str]
    submitted_at: datetime
    milestones_achieved: list[dict] = []

# ── Admin actions ─────────────────────────────────────────────────────────────

class StudyApprove(BaseModel):
    """Admin override approval — requires explicit rationale."""
    rationale:       str             # mandatory; logged in reviewer_notes
    confidence_score: Optional[int] = None   # legacy field; optional

class StudyReject(BaseModel):
    reviewer_notes: str

class StudyApproveResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                  str
    title:               str
    status:              str
    msa_number:          Optional[str] = None
    confidence_score:    Optional[int]
    reviewer_notes:      Optional[str]
    reviewed_at:         Optional[datetime]
    assigned_accessions: List[str] = []
    milestones_achieved: list[dict] = []


# ── Sample ────────────────────────────────────────────────────────────────

class SampleCreate(BaseModel):
    study_id:              str
    commodity_id:          int
    commodity_detail:      Optional[str] = None
    country_id:            int
    region:                Optional[str] = None
    district:              Optional[str] = None
    latitude:              Optional[float] = None
    longitude:             Optional[float] = None
    geo_precision:         Optional[str] = None
    collection_date:       Optional[date] = None
    collection_year:       Optional[int] = None
    collection_season:     Optional[str] = None
    planting_date:         Optional[date] = None
    harvest_date:          Optional[date] = None
    post_harvest_processing: Optional[str] = None
    food_chain_stage:      str
    food_chain_stage_other:Optional[str] = None
    is_composite:          bool = False
    n_units_composited:    Optional[int] = None
    sample_weight_g:       Optional[float] = None
    crop_variety:          Optional[str] = None
    production_system:     Optional[str] = None
    storage_type:          Optional[str] = None
    storage_type_other:    Optional[str] = None
    storage_duration_days: Optional[int] = None
    moisture_content_pct:  Optional[float] = None
    water_activity:        Optional[float] = None
    mean_temp_c:           Optional[float] = None
    mean_humidity_pct:     Optional[float] = None
    fungal_species:        Optional[List[str]] = None
    ncbi_accessions:       Optional[List[str]] = None
    irrigation_used:       Optional[bool] = None
    notes:                 Optional[str] = None

class SampleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                    str
    study_id:              str
    commodity_id:          int
    commodity_detail:      Optional[str]
    country_id:            int
    region:                Optional[str]
    district:              Optional[str]
    latitude:              Optional[float]
    longitude:             Optional[float]
    geo_precision:         Optional[str]
    collection_year:       Optional[int]
    collection_season:     Optional[str]
    planting_date:         Optional[date]
    harvest_date:          Optional[date]
    post_harvest_processing: Optional[str]
    food_chain_stage:      str
    food_chain_stage_other:Optional[str]
    is_composite:          bool
    n_units_composited:    Optional[int]
    storage_type:          Optional[str]
    storage_type_other:    Optional[str]
    storage_duration_days: Optional[int]
    moisture_content_pct:  Optional[float]
    water_activity:        Optional[float]
    mean_temp_c:           Optional[float]
    mean_humidity_pct:     Optional[float]
    crop_variety:          Optional[str]
    fungal_species:        Optional[List[str]]
    ncbi_accessions:       Optional[List[str]]
    irrigation_used:       Optional[bool]
    accession_number:      Optional[str]
    notes:                 Optional[str]
    created_at:            datetime


# ── Analysis ──────────────────────────────────────────────────────────────

class AnalysisCreate(BaseModel):
    sample_id:          str
    method_id:          int
    method_other:       Optional[str] = None
    laboratory_name:    Optional[str] = None
    lab_country_id:     Optional[int] = None
    is_accredited:      Optional[bool] = None
    accreditation_body: Optional[str] = None
    extraction_solvent: Optional[str] = None
    crm_used:           Optional[bool] = None
    crm_name:           Optional[str] = None
    recovery_pct:       Optional[float] = None
    analysis_year:      Optional[int] = None
    notes:              Optional[str] = None

class AnalysisResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:                 str
    sample_id:          str
    method_id:          int
    method_other:       Optional[str]
    laboratory_name:    Optional[str]
    lab_country_id:     Optional[int]
    is_accredited:      Optional[bool]
    accreditation_body: Optional[str]
    recovery_pct:       Optional[float]
    analysis_year:      Optional[int]
    notes:              Optional[str]
    created_at:         datetime


# ── Result ────────────────────────────────────────────────────────────────

class ResultCreate(BaseModel):
    analysis_id:        str
    toxin_id:           int
    n_samples_tested:   Optional[int] = None
    n_samples_positive: Optional[int] = None
    concentration_mean: Optional[float] = None
    concentration_median:Optional[float] = None
    concentration_min:  Optional[float] = None
    concentration_max:  Optional[float] = None
    concentration_sd:   Optional[float] = None
    lod:                Optional[float] = None
    loq:                Optional[float] = None
    unit:               str = "ug_per_kg"
    below_lod_stored_as:str = "zero"

class ResultResponse(BaseModel):
    """
    Full result row with all denormalised fields from Sample, Analysis, Study.
    Populated by the list_results endpoint via a single join query.
    """
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                    str
    analysis_id:           str
    toxin_id:              int
    n_samples_tested:      Optional[int]
    n_samples_positive:    Optional[int]
    pct_positive:          Optional[float]
    concentration_mean:    Optional[float]
    concentration_median:  Optional[float]
    concentration_min:     Optional[float]
    concentration_max:     Optional[float]
    concentration_sd:      Optional[float]
    lod:                   Optional[float]
    loq:                   Optional[float]
    unit:                  Optional[str]
    below_lod_stored_as:   Optional[str]
    exceeds_national_limit:Optional[bool]
    exceeds_codex_limit:   Optional[bool]
    # Denormalised from Sample
    commodity_id:          Optional[int]  = None
    country_id:            Optional[int]  = None
    region:                Optional[str]  = None
    district:              Optional[str]  = None
    latitude:              Optional[float]= None
    longitude:             Optional[float]= None
    collection_year:       Optional[int]  = None
    collection_season:     Optional[str]  = None
    planting_date:         Optional[date] = None
    harvest_date:          Optional[date] = None
    post_harvest_processing: Optional[str] = None
    food_chain_stage:      Optional[str]  = None
    production_system:     Optional[str]  = None
    storage_type:          Optional[str]  = None
    storage_duration_days: Optional[int]  = None
    moisture_content_pct:  Optional[float]= None
    water_activity:        Optional[float]= None
    mean_temp_c:           Optional[float]= None
    mean_humidity_pct:     Optional[float]= None
    crop_variety:          Optional[str]  = None
    is_composite:          Optional[bool] = None
    n_units_composited:    Optional[int]  = None
    fungal_species:        Optional[List[str]] = None
    ncbi_accessions:       Optional[List[str]] = None
    accession_number:      Optional[str]  = None
    # Denormalised from Analysis
    method_id:             Optional[int]  = None
    laboratory_name:       Optional[str]  = None
    is_accredited:         Optional[bool] = None
    recovery_pct:          Optional[float]= None
    # Denormalised from Study
    study_title:           Optional[str]  = None
    study_year:            Optional[int]  = None
    source_type:           Optional[str]  = None
    doi:                   Optional[str]  = None
    created_at:            datetime



# ── Study Detail (reviewer full view) ────────────────────────────────────────

class ResultSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                    str
    toxin_id:              int
    toxin_name:            Optional[str] = None
    toxin_abbreviation:    Optional[str] = None
    concentration_mean:    Optional[float]
    concentration_sd:      Optional[float]
    concentration_min:     Optional[float]
    concentration_max:     Optional[float]
    n_samples_tested:      Optional[int]
    n_samples_positive:    Optional[int]
    unit:                  Optional[str]
    lod:                   Optional[float]
    loq:                   Optional[float]
    below_lod_stored_as:   Optional[str]

class AnalysisSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                str
    method_id:         Optional[int]
    method_name:       Optional[str] = None
    laboratory_name:   Optional[str]
    lab_country:       Optional[str] = None
    analysis_year:     Optional[int]
    is_accredited:     Optional[bool]
    accreditation_body:Optional[str]
    recovery_pct:      Optional[float]
    extraction_solvent:Optional[str]
    crm_used:          Optional[bool]
    crm_name:          Optional[str]
    notes:             Optional[str]
    results:           List[ResultSummary] = []

class SampleDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                    str
    accession_number:      Optional[str]
    commodity_name:        Optional[str] = None
    commodity_detail:      Optional[str]
    country_name:          Optional[str] = None
    region:                Optional[str]
    district:              Optional[str]
    latitude:              Optional[float]
    longitude:             Optional[float]
    geo_precision:         Optional[str]
    food_chain_stage:      Optional[str]
    food_chain_stage_other:Optional[str]
    collection_year:       Optional[int]
    collection_season:     Optional[str]
    planting_date:         Optional[date]
    harvest_date:          Optional[date]
    post_harvest_processing: Optional[str]
    crop_variety:          Optional[str]
    production_system:     Optional[str]
    storage_type:          Optional[str]
    storage_type_other:    Optional[str]
    storage_duration_days: Optional[int]
    moisture_content_pct:  Optional[float]
    water_activity:        Optional[float]
    mean_temp_c:           Optional[float]
    mean_humidity_pct:     Optional[float]
    is_composite:          Optional[bool]
    n_units_composited:    Optional[int]
    sample_weight_g:       Optional[float]
    irrigation_used:       Optional[bool]
    fungal_species:        Optional[List[str]]
    ncbi_accessions:       Optional[List[str]]
    notes:                 Optional[str]
    analyses:              List[AnalysisSummary] = []

class StudyDetailResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                       str
    title:                    str
    source_type:              str
    status:                   str
    msa_number:               Optional[str]
    authors:                  Optional[List[str]]
    doi:                      Optional[str]
    journal:                  Optional[str]
    year:                     Optional[int]
    n_samples_declared:       Optional[int]
    result_type:              Optional[str]
    confidence_score:         Optional[int]
    reviewer_notes:           Optional[str]
    is_embargoed:             bool = False
    embargo_until:            Optional[datetime] = None
    embargo_reason:           Optional[str] = None
    submitted_by_name:        Optional[str] = None
    submitted_by_institution: Optional[str] = None
    created_at:               datetime
    reviewed_at:              Optional[datetime]
    samples:                  List[SampleDetail] = []


class StudyDetailLookupResponse(StudyDetailResponse):
    lookup_mode:              Optional[str] = None


class SampleStudySummary(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                       str
    title:                    str
    msa_number:               Optional[str] = None
    source_type:              str
    status:                   str
    year:                     Optional[int] = None
    journal:                  Optional[str] = None
    result_type:              Optional[str] = None
    n_samples_declared:       Optional[int] = None
    submitted_by_name:        Optional[str] = None
    submitted_by_institution: Optional[str] = None
    created_at:               datetime
    reviewed_at:              Optional[datetime] = None


class SampleDetailResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:                    str
    accession_number:      Optional[str]
    commodity_name:        Optional[str] = None
    commodity_detail:      Optional[str]
    country_name:          Optional[str] = None
    region:                Optional[str]
    district:              Optional[str]
    latitude:              Optional[float]
    longitude:             Optional[float]
    geo_precision:         Optional[str]
    food_chain_stage:      Optional[str]
    food_chain_stage_other:Optional[str]
    collection_year:       Optional[int]
    collection_season:     Optional[str]
    planting_date:         Optional[date]
    harvest_date:          Optional[date]
    post_harvest_processing: Optional[str]
    crop_variety:          Optional[str]
    production_system:     Optional[str]
    storage_type:          Optional[str]
    storage_type_other:    Optional[str]
    storage_duration_days: Optional[int]
    moisture_content_pct:  Optional[float]
    water_activity:        Optional[float]
    mean_temp_c:           Optional[float]
    mean_humidity_pct:     Optional[float]
    is_composite:          Optional[bool]
    n_units_composited:    Optional[int]
    sample_weight_g:       Optional[float]
    irrigation_used:       Optional[bool]
    fungal_species:        Optional[List[str]]
    ncbi_accessions:       Optional[List[str]]
    notes:                 Optional[str]
    created_at:            datetime
    study:                 SampleStudySummary
    analyses:              List[AnalysisSummary] = []


# ── Bulk Ingest ───────────────────────────────────────────────────────────

class BulkIngestSampleRow(BaseModel):
    """One sample entry in a bulk ingest request: sample + analysis + 1..N results."""
    sample:   SampleCreate
    analysis: AnalysisCreate
    results:  List[ResultCreate]

class BulkIngestRequest(BaseModel):
    samples: List[BulkIngestSampleRow]

class BulkIngestCreated(BaseModel):
    row:         int
    sample_id:   str
    analysis_id: str
    result_ids:  List[str]

class BulkIngestError(BaseModel):
    row:    int
    reason: str

class BulkIngestResponse(BaseModel):
    created: List[BulkIngestCreated]
    errors:  List[BulkIngestError]
    total_requested: int
    total_created:   int


# ── Regulatory Limits ─────────────────────────────────────────────────────

class RegulatoryLimitCreate(BaseModel):
    country_id:       Optional[int] = None
    toxin_id:         int
    commodity_id:     Optional[int] = None
    limit_type:       str
    population_group: str = "general"
    limit_value:      float = Field(..., gt=0)
    unit:             str = "ug_per_kg"
    is_codex:         bool = False
    source_document:  Optional[str] = None
    effective_date:   Optional[date] = None
    notes:            Optional[str] = None

class RegulatoryLimitUpdate(BaseModel):
    country_id:       Optional[int] = None
    toxin_id:         Optional[int] = None
    commodity_id:     Optional[int] = None
    limit_type:       Optional[str] = None
    population_group: Optional[str] = None
    limit_value:      Optional[float] = Field(None, gt=0)
    unit:             Optional[str] = None
    is_codex:         Optional[bool] = None
    source_document:  Optional[str] = None
    effective_date:   Optional[date] = None
    notes:            Optional[str] = None

class RegulatoryLimitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True)
    id:               int
    country_id:       Optional[int]
    toxin_id:         int
    commodity_id:     Optional[int]
    limit_type:       str
    population_group: str
    limit_value:      float
    unit:             str
    is_codex:         bool
    source_document:  Optional[str]
    effective_date:   Optional[date]
    notes:            Optional[str]


# ── Newsletter ────────────────────────────────────────────────────────────

class NewsletterCreate(BaseModel):
    title:       str
    summary:     str
    body_html:   str
    is_published:bool = False

class NewsletterUpdate(BaseModel):
    title:       Optional[str] = None
    summary:     Optional[str] = None
    body_html:   Optional[str] = None
    is_published:Optional[bool] = None

class NewsletterResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:           str
    title:        str
    summary:      str
    body_html:    str
    is_published: bool
    published_at: Optional[datetime]
    email_sent:   bool
    email_sent_at:Optional[datetime]
    author_id:    str
    created_at:   datetime

class NewsletterPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:           str
    title:        str
    summary:      str
    published_at: Optional[datetime]
    created_at:   datetime


# Homepage content

class HomepageAdItem(BaseModel):
    slot: str
    title: str
    body: str
    media_label: str
    image_url: Optional[str] = None
    href: Optional[str] = None


class HomepageCollaboratorItem(BaseModel):
    name: str
    href: Optional[str] = None
    image_url: Optional[str] = None


class HomepageContentResponse(BaseModel):
    ads: List[HomepageAdItem]
    collaborators: List[HomepageCollaboratorItem]


class HomepageContentUpdate(BaseModel):
    ads: List[HomepageAdItem]
    collaborators: List[HomepageCollaboratorItem]


# =============================================================================
# MycotoxAtlas — Public API Schemas
# Append these to the bottom of schemas.py
# =============================================================================



# ── Generic paginated envelope ─────────────────────────────────────────────────

T = TypeVar("T")


class PaginatedResponse(BaseModel, Generic[T]):
    success: bool = True
    count:   int  = Field(..., description="Records returned in this page")
    total:   int  = Field(..., description="Total matching records")
    limit:   int
    offset:  int
    data:    List[T]


class ErrorDetail(BaseModel):
    code:    str
    message: str


class ErrorResponse(BaseModel):
    success: bool = False
    error:   ErrorDetail


# ── Public study schema ────────────────────────────────────────────────────────
# Strict allowlist — internal fields (reviewer_notes, submitted_by, etc.) are
# never present. Only approved studies reach these schemas.

class PublicStudyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    msa_number:       Optional[str]
    title:            str
    authors:          Optional[List[str]]
    doi:              Optional[str]
    journal:          Optional[str]
    year:             Optional[int]
    source_type:      str
    quality_tier:     Optional[str]
    final_score:      Optional[Decimal]
    n_samples_declared: Optional[int]
    result_type:      Optional[str]
    created_at:       datetime

    # Computed in service layer — not a DB column
    sample_count:     Optional[int] = None


# ── Public sample / occurrence schema ─────────────────────────────────────────

class PublicCountryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    iso2:      str
    iso3:      str
    name:      str
    un_region: Optional[str]
    au_region: Optional[str]


class PublicCommodityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name:       str
    category:   str
    codex_code: Optional[str]


class PublicMethodOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name:            str
    abbreviation:    str
    category:        str
    confidence_tier: int


class PublicToxinOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name:               str
    abbreviation:       str
    group_name:         Optional[str]
    cas_number:         Optional[str]
    iarc_classification: Optional[str]


class PublicResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    toxin:                PublicToxinOut
    n_samples_tested:     Optional[int]
    n_samples_positive:   Optional[int]
    pct_positive:         Optional[Decimal]
    concentration_mean:   Optional[Decimal]
    concentration_median: Optional[Decimal]
    concentration_min:    Optional[Decimal]
    concentration_max:    Optional[Decimal]
    concentration_sd:     Optional[Decimal]
    lod:                  Optional[Decimal]
    loq:                  Optional[Decimal]
    unit:                 str
    below_lod_stored_as:  str
    exceeds_national_limit: Optional[bool]
    exceeds_codex_limit:    Optional[bool]


class PublicAnalysisOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    method:             PublicMethodOut
    method_other:       Optional[str]
    laboratory_name:    Optional[str]
    # lab country name only — not the internal FK
    lab_country:        Optional[str] = None
    is_accredited:      Optional[bool]
    accreditation_body: Optional[str]
    extraction_solvent: Optional[str]
    cleanup_method:     Optional[str]
    crm_used:           Optional[bool]
    recovery_pct:       Optional[Decimal]
    analysis_year:      Optional[int]
    results:            List[PublicResultOut]


class PublicSampleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Provenance
    mta_number:          Optional[str] = Field(None, alias="accession_number")
    study_msa:           Optional[str] = None   # injected by service
    study_title:         Optional[str] = None   # injected by service
    study_doi:           Optional[str] = None   # injected by service
    publication_year:    Optional[int] = None   # injected by service

    # Location
    country:             PublicCountryOut
    region:              Optional[str]
    district:            Optional[str]
    latitude:            Optional[Decimal]
    longitude:           Optional[Decimal]
    geo_precision:       Optional[str]

    # Sample metadata
    commodity:           PublicCommodityOut
    commodity_detail:    Optional[str]
    food_chain_stage:    str
    collection_year:     Optional[int]
    collection_season:   Optional[str]
    is_composite:        bool
    n_units_composited:  Optional[int]
    sample_weight_g:     Optional[Decimal]
    production_system:   Optional[str]
    storage_type:        Optional[str]
    storage_duration_days: Optional[int]
    moisture_content_pct:  Optional[Decimal]
    water_activity:        Optional[Decimal]
    fungal_species:        Optional[List[str]]

    analyses: List[PublicAnalysisOut]

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


# ── Reference list schemas ─────────────────────────────────────────────────────

class PublicCountryListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:        int
    name:      str
    iso2:      str
    iso3:      str
    un_region: Optional[str]
    au_region: Optional[str]
    is_african: bool


class PublicToxinListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:                  int
    name:                str
    abbreviation:        str
    group_name:          Optional[str]
    producing_fungi:     Optional[List[str]]
    cas_number:          Optional[str]
    iarc_classification: Optional[str]


class PublicCommodityListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id:         int
    name:       str
    category:   str
    codex_code: Optional[str]



class ContactRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    email: EmailStr
    institution: str | None = Field(default=None, max_length=150)
    subject: str = Field(..., min_length=3, max_length=150)
    message: str = Field(..., min_length=10, max_length=5000)
    website: str | None = ""


class ContactResponse(BaseModel):
    success: bool
    message: str


# ── Search schemas ─────────────────────────────────────────────────────────────

class SearchResultItem(BaseModel):
    entity_type:      str
    entity_id:        str
    accession:        Optional[str]
    display_title:    Optional[str]
    doi:              Optional[str]
    publication_year: Optional[int]
    quality_tier:     Optional[str]
    final_score:      Optional[Decimal]
    country_iso2:     Optional[str]
    country_name:     Optional[str]
    mycotoxin_name:   Optional[str]
    mycotoxin_abbr:   Optional[str]
    commodity_name:   Optional[str]
    commodity_category: Optional[str]


class FederatedSearchResponse(BaseModel):
    success:  bool = True
    query:    str
    studies:     PaginatedResponse[SearchResultItem]
    occurrences: PaginatedResponse[SearchResultItem]


class SuggestItem(BaseModel):
    category: str   # mycotoxin | commodity | country | msa
    label:    str
    sublabel: Optional[str]


class SuggestResponse(BaseModel):
    success: bool = True
    query:   str
    results: List[SuggestItem]


# ── API Key schemas ────────────────────────────────────────────────────────────
# Used internally by the webhook and key service — never expose key_hash.

class ApiKeyPublicOut(BaseModel):
    """Returned once at key creation — the only time the plain key is shown."""
    model_config = ConfigDict(from_attributes=True)

    key_prefix:   str
    tier:         str
    email:        str
    expires_at:   datetime
    created_at:   datetime
    # plain_key is added by the service layer, not from DB
    plain_key:    Optional[str] = None


class ApiKeyStatusOut(BaseModel):
    """Safe status check — no hashes, no plain keys."""
    model_config = ConfigDict(from_attributes=True)

    key_prefix:     str
    tier:           str
    status:         str
    expires_at:     datetime
    last_used_at:   Optional[datetime]
    total_requests: int


# ── Export schemas ─────────────────────────────────────────────────────────────

class ExportParams(BaseModel):
    """Query params validated before any export query runs."""
    country:      Optional[str]  = None
    mycotoxin:    Optional[str]  = None
    year_from:    Optional[int]  = Field(None, ge=1900, le=2100)
    year_to:      Optional[int]  = Field(None, ge=1900, le=2100)
    sample_type:  Optional[str]  = None
    quality_tier: Optional[str]  = None
    limit:        int            = Field(1000, ge=1, le=10_000)
    offset:       int            = Field(0, ge=0)
