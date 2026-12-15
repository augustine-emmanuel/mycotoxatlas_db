from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from datetime import datetime

from app.database import get_db
from app.models import (
    Sample, Study, Analysis, User, UserRole, RecordStatus, FoodChainStage,
    StorageType, ProdSystem, Season, GeoPrecision, RefCountry, RefCommodity,
    RefToxin, RefMethod
)
from app.schemas import SampleCreate, SampleResponse, SampleDetailResponse
from app.routers.users import get_current_user, get_optional_user

router = APIRouter()


def _can_view_sample(sample: Sample, current_user: User | None) -> bool:
    study = sample.study
    if study.status == RecordStatus.approved:
        return True
    if current_user is None:
        return False
    if current_user.role in [UserRole.admin, UserRole.superadmin, UserRole.reviewer]:
        return True
    return str(study.submitted_by) == str(current_user.id)


def _build_sample_detail_response(sample: Sample, db: Session) -> SampleDetailResponse:
    countries = {r.id: r for r in db.query(RefCountry).all()}
    commodities = {r.id: r for r in db.query(RefCommodity).all()}
    toxins = {r.id: r for r in db.query(RefToxin).all()}
    methods = {r.id: r for r in db.query(RefMethod).all()}

    from app.schemas import AnalysisSummary, ResultSummary, SampleStudySummary

    commodity = commodities.get(sample.commodity_id)
    country = countries.get(sample.country_id)
    study = sample.study
    submitter = study.submitted_by_user if study else None

    analyses_out = []
    for analysis in sample.analyses:
        method = methods.get(analysis.method_id)
        lab_country = countries.get(analysis.lab_country_id)
        results_out = []
        for res in analysis.results:
            toxin = toxins.get(res.toxin_id)
            results_out.append(ResultSummary(
                id=str(res.id),
                toxin_id=res.toxin_id,
                toxin_name=toxin.name if toxin else None,
                toxin_abbreviation=toxin.abbreviation if toxin else None,
                concentration_mean=float(res.concentration_mean) if res.concentration_mean is not None else None,
                concentration_sd=float(res.concentration_sd) if res.concentration_sd is not None else None,
                concentration_min=float(res.concentration_min) if res.concentration_min is not None else None,
                concentration_max=float(res.concentration_max) if res.concentration_max is not None else None,
                n_samples_tested=res.n_samples_tested,
                n_samples_positive=res.n_samples_positive,
                unit=res.unit.value if res.unit else "ug_per_kg",
                lod=float(res.lod) if res.lod is not None else None,
                loq=float(res.loq) if res.loq is not None else None,
                below_lod_stored_as=res.below_lod_stored_as,
            ))
        analyses_out.append(AnalysisSummary(
            id=str(analysis.id),
            method_id=analysis.method_id,
            method_name=method.name if method else None,
            laboratory_name=analysis.laboratory_name,
            lab_country=lab_country.name if lab_country else None,
            analysis_year=analysis.analysis_year,
            is_accredited=analysis.is_accredited,
            accreditation_body=analysis.accreditation_body,
            recovery_pct=float(analysis.recovery_pct) if analysis.recovery_pct is not None else None,
            extraction_solvent=analysis.extraction_solvent,
            crm_used=analysis.crm_used,
            crm_name=analysis.crm_name,
            notes=analysis.notes,
            results=results_out,
        ))

    return SampleDetailResponse(
        id=str(sample.id),
        accession_number=sample.accession_number,
        commodity_name=commodity.name if commodity else None,
        commodity_detail=sample.commodity_detail,
        country_name=country.name if country else None,
        region=sample.region,
        district=sample.district,
        latitude=float(sample.latitude) if sample.latitude is not None else None,
        longitude=float(sample.longitude) if sample.longitude is not None else None,
        geo_precision=sample.geo_precision.value if sample.geo_precision else None,
        food_chain_stage=sample.food_chain_stage.value if sample.food_chain_stage else None,
        food_chain_stage_other=sample.food_chain_stage_other,
        collection_year=sample.collection_year,
        collection_season=sample.collection_season.value if sample.collection_season else None,
        planting_date=sample.planting_date,
        harvest_date=sample.harvest_date,
        post_harvest_processing=sample.post_harvest_processing,
        crop_variety=sample.crop_variety,
        production_system=sample.production_system.value if sample.production_system else None,
        storage_type=sample.storage_type.value if sample.storage_type else None,
        storage_type_other=sample.storage_type_other,
        storage_duration_days=sample.storage_duration_days,
        moisture_content_pct=float(sample.moisture_content_pct) if sample.moisture_content_pct is not None else None,
        water_activity=float(sample.water_activity) if sample.water_activity is not None else None,
        mean_temp_c=float(sample.mean_temp_c) if sample.mean_temp_c is not None else None,
        mean_humidity_pct=float(sample.mean_humidity_pct) if sample.mean_humidity_pct is not None else None,
        is_composite=sample.is_composite,
        n_units_composited=sample.n_units_composited,
        sample_weight_g=float(sample.sample_weight_g) if sample.sample_weight_g is not None else None,
        irrigation_used=sample.irrigation_used,
        fungal_species=sample.fungal_species,
        ncbi_accessions=sample.ncbi_accessions,
        notes=sample.notes,
        created_at=sample.created_at,
        study=SampleStudySummary(
            id=str(study.id),
            title=study.title,
            msa_number=study.msa_number,
            source_type=study.source_type.value,
            status=study.status.value,
            year=study.year,
            journal=study.journal,
            result_type=study.result_type,
            n_samples_declared=study.n_samples_declared,
            submitted_by_name=submitter.full_name if submitter else None,
            submitted_by_institution=submitter.institution if submitter else None,
            created_at=study.created_at,
            reviewed_at=study.reviewed_at,
        ),
        analyses=analyses_out,
    )


@router.get("/", response_model=list[SampleResponse])
def list_samples(
    study_id: str = None,
    skip:  int = Query(default=0,   ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    q = db.query(Sample).join(Study, Sample.study_id == Study.id)
    if current_user is None:
        q = q.filter(Study.status == RecordStatus.approved)
    elif current_user.role not in [UserRole.admin, UserRole.superadmin, UserRole.reviewer]:
        q = q.filter(
            (Study.status == RecordStatus.approved) |
            (Study.submitted_by == str(current_user.id))
        )
    if study_id:
        q = q.filter(Sample.study_id == study_id)
    return q.offset(skip).limit(limit).all()


@router.get("/by-accession/{accession_number}/detail", response_model=SampleDetailResponse)
def get_sample_by_accession_detail(
    accession_number: str,
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    sample = db.query(Sample).join(Study, Sample.study_id == Study.id).filter(
        Sample.accession_number == accession_number
    ).first()
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")
    if not _can_view_sample(sample, current_user):
        raise HTTPException(status_code=403, detail="Access denied")
    return _build_sample_detail_response(sample, db)


@router.get("/{sample_id}", response_model=SampleResponse)
def get_sample(sample_id: str, current_user: User = Depends(get_optional_user), db: Session = Depends(get_db)):
    sample = db.query(Sample).join(Study, Sample.study_id == Study.id).filter(Sample.id == sample_id).first()
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")
    if not _can_view_sample(sample, current_user):
        raise HTTPException(status_code=403, detail="Access denied")
    return sample


@router.get("/{sample_id}/detail", response_model=SampleDetailResponse)
def get_sample_detail(
    sample_id: str,
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    sample = db.query(Sample).join(Study, Sample.study_id == Study.id).filter(Sample.id == sample_id).first()
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")
    if not _can_view_sample(sample, current_user):
        raise HTTPException(status_code=403, detail="Access denied")
    return _build_sample_detail_response(sample, db)


@router.post("/", response_model=SampleResponse)
def create_sample(data: SampleCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    study = db.query(Study).filter(Study.id == data.study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin and str(study.submitted_by) != str(current_user.id):
        raise HTTPException(status_code=403, detail="Access denied")
    if not is_admin and study.status not in [RecordStatus.draft, RecordStatus.pending]:
        raise HTTPException(status_code=400, detail="Cannot add samples to a study that is under review or approved")

    # 3C: Enforce declared sample count so the database cannot silently exceed it
    if study.n_samples_declared is not None:
        current_count = db.query(Sample).filter(Sample.study_id == study.id).count()
        if current_count >= study.n_samples_declared:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Study declared {study.n_samples_declared} sample(s); "
                    f"already has {current_count}. "
                    "Update the declared count via PATCH /studies/{id} first."
                ),
            )

    def safe_enum(cls, val):
        if val is None: return None
        try: return cls(val)
        except ValueError: return None

    sample = Sample(
        study_id             = data.study_id,
        commodity_id         = data.commodity_id,
        commodity_detail     = data.commodity_detail,
        country_id           = data.country_id,
        region               = data.region,
        district             = data.district,
        latitude             = data.latitude,
        longitude            = data.longitude,
        geo_precision        = safe_enum(GeoPrecision, data.geo_precision),
        collection_year      = data.collection_year,
        collection_season    = safe_enum(Season, data.collection_season),
        planting_date        = data.planting_date,
        harvest_date         = data.harvest_date,
        post_harvest_processing = data.post_harvest_processing,
        food_chain_stage     = FoodChainStage(data.food_chain_stage),
        food_chain_stage_other = data.food_chain_stage_other,
        is_composite         = data.is_composite,
        n_units_composited   = data.n_units_composited,
        sample_weight_g      = data.sample_weight_g,
        crop_variety         = data.crop_variety,
        production_system    = safe_enum(ProdSystem, data.production_system),
        storage_type         = safe_enum(StorageType, data.storage_type),
        storage_type_other   = data.storage_type_other,
        storage_duration_days= data.storage_duration_days,
        moisture_content_pct = data.moisture_content_pct,
        water_activity       = data.water_activity,
        mean_temp_c          = data.mean_temp_c,
        mean_humidity_pct    = data.mean_humidity_pct,
        fungal_species       = data.fungal_species,
        ncbi_accessions      = data.ncbi_accessions,
        irrigation_used      = data.irrigation_used,
        notes                = data.notes,
    )
    db.add(sample)
    db.commit()
    db.refresh(sample)
    return sample


@router.delete("/{sample_id}")
def delete_sample(sample_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sample = db.query(Sample).filter(Sample.id == sample_id).first()
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin:
        study = db.query(Study).filter(Study.id == sample.study_id).first()
        if not study or str(study.submitted_by) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Access denied")
        if study.status not in [RecordStatus.draft, RecordStatus.pending]:
            raise HTTPException(status_code=400, detail="Cannot delete from an approved study")
    db.delete(sample)
    db.commit()
    return {"message": "Sample deleted"}
