from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Result, Analysis, Sample, Study, User, UserRole, RecordStatus, ConcUnit
from app.schemas import ResultCreate, ResultResponse
from app.routers.users import get_current_user, get_optional_user
import logging

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/", response_model=list[ResultResponse])
def list_results(
    analysis_id:            str  = None,
    toxin_id:               int  = None,
    country_id:             int  = None,
    commodity_id:           int  = None,
    food_chain_stage:       str  = None,
    exceeds_national_limit: bool = None,
    exceeds_codex_limit:    bool = None,
    skip:  int = Query(default=0,   ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    q = (
        db.query(Result)
        .join(Analysis, Result.analysis_id == Analysis.id)
        .join(Sample,   Analysis.sample_id == Sample.id)
        .join(Study,    Sample.study_id    == Study.id)
    )

    # Visibility
    if current_user is None:
        q = q.filter(Study.status == RecordStatus.approved)
    elif current_user.role in [UserRole.admin, UserRole.superadmin, UserRole.reviewer]:
        pass
    else:
        q = q.filter(
            (Study.status == RecordStatus.approved) |
            (Study.submitted_by == str(current_user.id))
        )

    # Filters
    if analysis_id:            q = q.filter(Result.analysis_id == analysis_id)
    if toxin_id:               q = q.filter(Result.toxin_id == toxin_id)
    if country_id:             q = q.filter(Sample.country_id == country_id)
    if commodity_id:           q = q.filter(Sample.commodity_id == commodity_id)
    if food_chain_stage:       q = q.filter(Sample.food_chain_stage == food_chain_stage)
    if exceeds_national_limit is not None:
        q = q.filter(Result.exceeds_national_limit == exceeds_national_limit)
    if exceeds_codex_limit is not None:
        q = q.filter(Result.exceeds_codex_limit == exceeds_codex_limit)

    # 3D: Use labelled columns so the mapping is name-based, not positional.
    # Positional indexing breaks silently whenever add_columns() order changes.
    rows = (
        q.add_columns(
            Sample.commodity_id.label("s_commodity_id"),
            Sample.country_id.label("s_country_id"),
            Sample.region.label("s_region"),
            Sample.district.label("s_district"),
            Sample.latitude.label("s_latitude"),
            Sample.longitude.label("s_longitude"),
            Sample.collection_year.label("s_collection_year"),
            Sample.collection_season.label("s_collection_season"),
            Sample.planting_date.label("s_planting_date"),
            Sample.harvest_date.label("s_harvest_date"),
            Sample.post_harvest_processing.label("s_post_harvest_processing"),
            Sample.food_chain_stage.label("s_food_chain_stage"),
            Sample.production_system.label("s_production_system"),
            Sample.storage_type.label("s_storage_type"),
            Sample.storage_duration_days.label("s_storage_duration_days"),
            Sample.moisture_content_pct.label("s_moisture_content_pct"),
            Sample.water_activity.label("s_water_activity"),
            Sample.mean_temp_c.label("s_mean_temp_c"),
            Sample.mean_humidity_pct.label("s_mean_humidity_pct"),
            Sample.crop_variety.label("s_crop_variety"),
            Sample.is_composite.label("s_is_composite"),
            Sample.n_units_composited.label("s_n_units_composited"),
            Sample.fungal_species.label("s_fungal_species"),
            Sample.ncbi_accessions.label("s_ncbi_accessions"),
            Sample.accession_number.label("s_accession_number"),
            Analysis.method_id.label("a_method_id"),
            Analysis.laboratory_name.label("a_laboratory_name"),
            Analysis.is_accredited.label("a_is_accredited"),
            Analysis.recovery_pct.label("a_recovery_pct"),
            Study.title.label("st_title"),
            Study.year.label("st_year"),
            Study.source_type.label("st_source_type"),
            Study.doi.label("st_doi"),
        )
        .offset(skip).limit(limit)
        .all()
    )

    def _f(v):
        """Cast Decimal/numeric column to float, return None if falsy."""
        return float(v) if v is not None else None

    enriched = []
    for row in rows:
        r = row.Result
        m = row._mapping  # named access — immune to column reordering
        enriched.append(ResultResponse(
            id=str(r.id),
            analysis_id=str(r.analysis_id),
            toxin_id=r.toxin_id,
            n_samples_tested=r.n_samples_tested,
            n_samples_positive=r.n_samples_positive,
            pct_positive=_f(r.pct_positive),
            concentration_mean=_f(r.concentration_mean),
            concentration_median=_f(r.concentration_median),
            concentration_min=_f(r.concentration_min),
            concentration_max=_f(r.concentration_max),
            concentration_sd=_f(r.concentration_sd),
            lod=_f(r.lod),
            loq=_f(r.loq),
            unit=r.unit.value if r.unit else "ug_per_kg",
            below_lod_stored_as=r.below_lod_stored_as,
            exceeds_national_limit=r.exceeds_national_limit,
            exceeds_codex_limit=r.exceeds_codex_limit,
            commodity_id=m["s_commodity_id"],
            country_id=m["s_country_id"],
            region=m["s_region"],
            district=m["s_district"],
            latitude=_f(m["s_latitude"]),
            longitude=_f(m["s_longitude"]),
            collection_year=m["s_collection_year"],
            collection_season=m["s_collection_season"].value if m["s_collection_season"] else None,
            planting_date=m["s_planting_date"],
            harvest_date=m["s_harvest_date"],
            post_harvest_processing=m["s_post_harvest_processing"],
            food_chain_stage=m["s_food_chain_stage"].value  if m["s_food_chain_stage"]  else None,
            production_system=m["s_production_system"].value if m["s_production_system"] else None,
            storage_type=m["s_storage_type"].value           if m["s_storage_type"]      else None,
            storage_duration_days=m["s_storage_duration_days"],
            moisture_content_pct=_f(m["s_moisture_content_pct"]),
            water_activity=_f(m["s_water_activity"]),
            mean_temp_c=_f(m["s_mean_temp_c"]),
            mean_humidity_pct=_f(m["s_mean_humidity_pct"]),
            crop_variety=m["s_crop_variety"],
            is_composite=m["s_is_composite"],
            n_units_composited=m["s_n_units_composited"],
            fungal_species=m["s_fungal_species"],
            ncbi_accessions=m["s_ncbi_accessions"],
            accession_number=m["s_accession_number"],
            method_id=m["a_method_id"],
            laboratory_name=m["a_laboratory_name"],
            is_accredited=m["a_is_accredited"],
            recovery_pct=_f(m["a_recovery_pct"]),
            study_title=m["st_title"],
            study_year=m["st_year"],
            source_type=m["st_source_type"].value if m["st_source_type"] else None,
            doi=m["st_doi"],
            created_at=r.created_at,
        ))
    return enriched


@router.post("/", response_model=ResultResponse)
def create_result(data: ResultCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    analysis = db.query(Analysis).filter(Analysis.id == data.analysis_id).first()
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")
    sample = db.query(Sample).filter(Sample.id == analysis.sample_id).first()
    study  = db.query(Study).filter(Study.id == sample.study_id).first()
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin and str(study.submitted_by) != str(current_user.id):
        raise HTTPException(status_code=403, detail="Access denied")

    # Auto-compute pct_positive
    pct = None
    if data.n_samples_tested and data.n_samples_tested > 0 and data.n_samples_positive is not None:
        pct = round((data.n_samples_positive / data.n_samples_tested) * 100, 2)

    try:
        unit = ConcUnit(data.unit)
    except ValueError:
        unit = ConcUnit.ug_per_kg

    result = Result(
        analysis_id         = data.analysis_id,
        toxin_id            = data.toxin_id,
        n_samples_tested    = data.n_samples_tested,
        n_samples_positive  = data.n_samples_positive,
        pct_positive        = pct,
        concentration_mean  = data.concentration_mean,
        concentration_median= data.concentration_median,
        concentration_min   = data.concentration_min,
        concentration_max   = data.concentration_max,
        concentration_sd    = data.concentration_sd,
        lod                 = data.lod,
        loq                 = data.loq,
        unit                = unit,
        below_lod_stored_as = data.below_lod_stored_as,
    )
    db.add(result)
    db.commit()
    db.refresh(result)

    # Return a basic response (no join needed for creation)
    return ResultResponse(
        id=str(result.id), analysis_id=str(result.analysis_id),
        toxin_id=result.toxin_id,
        n_samples_tested=result.n_samples_tested,
        n_samples_positive=result.n_samples_positive,
        pct_positive=float(result.pct_positive) if result.pct_positive else None,
        concentration_mean=float(result.concentration_mean) if result.concentration_mean else None,
        concentration_median=None, concentration_min=None, concentration_max=None, concentration_sd=None,
        lod=float(result.lod) if result.lod else None,
        loq=float(result.loq) if result.loq else None,
        unit=result.unit.value if result.unit else "ug_per_kg",
        below_lod_stored_as=result.below_lod_stored_as,
        exceeds_national_limit=None, exceeds_codex_limit=None,
        created_at=result.created_at,
    )


@router.delete("/{result_id}")
def delete_result(result_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = db.query(Result).filter(Result.id == result_id).first()
    if not result:
        raise HTTPException(status_code=404, detail="Result not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin:
        analysis = db.query(Analysis).filter(Analysis.id == result.analysis_id).first()
        sample   = db.query(Sample).filter(Sample.id == analysis.sample_id).first()
        study    = db.query(Study).filter(Study.id == sample.study_id).first()
        if str(study.submitted_by) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Access denied")
    db.delete(result)
    db.commit()
    return {"message": "Result deleted"}
