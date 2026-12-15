from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from datetime import date, datetime, timezone
from io import BytesIO
from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

from app.database import get_db
from app.models import (
    Study, Sample, Analysis, Result, User, UserRole, RecordStatus, SourceType,
    ConcUnit, FoodChainStage, StorageType, ProdSystem, Season, GeoPrecision,
    QualityTier, StudyReview, StudyEmbargoAudit
)
from app.models import RefCountry, RefCommodity, RefToxin, RefMethod
from sqlalchemy import func
from app.schemas import (
    StudyCreate, StudyResponse, StudyApprove, StudyReject, StudyApproveResponse,
    StudySubmitResponse, StudyDetailLookupResponse,
    BulkIngestRequest, BulkIngestResponse, BulkIngestCreated, BulkIngestError,
    StudyReviewSubmit, StudyReviewResponse,
)
from app.routers.users import get_current_user, get_optional_user
from app.services import assign_accession_numbers, assign_msa_number
from app.core.search_service import refresh_search_index_sync
import logging
from app.milestones import (
    check_milestones_after_submission,
    check_milestones_after_approval,
    check_milestones_after_review,
    AchievedMilestone,
)

from app.services import refresh_user_score

logger = logging.getLogger(__name__)
router = APIRouter()

EXCEL_IMPORT_COLUMNS = [
    "sample_key", "analysis_key", "country", "region", "district", "latitude", "longitude",
    "geo_precision", "commodity", "commodity_detail", "food_chain_stage", "food_chain_stage_other",
    "collection_date", "collection_year", "collection_season", "planting_date", "harvest_date",
    "post_harvest_processing", "crop_variety", "production_system", "storage_type",
    "storage_type_other", "storage_duration_days", "sample_weight_g", "is_composite",
    "n_units_composited", "moisture_content_pct", "water_activity", "mean_temp_c",
    "mean_humidity_pct", "fungal_species", "ncbi_accessions", "irrigation_used",
    "sample_notes", "method", "method_other", "laboratory_name", "lab_country",
    "analysis_year", "is_accredited", "accreditation_body", "crm_used", "crm_name",
    "recovery_pct", "extraction_solvent", "analysis_notes", "toxin", "unit",
    "below_lod_stored_as", "n_samples_tested", "n_samples_positive", "lod", "loq",
    "concentration_mean", "concentration_median", "concentration_min", "concentration_max",
    "concentration_sd",
]

EXCEL_REQUIRED_COLUMNS = ["sample_key", "analysis_key", "country", "commodity", "food_chain_stage", "method", "toxin", "concentration_mean"]


def _norm_cell(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def _lower_key(value):
    return str(value or "").strip().lower()


def _to_int(value):
    value = _norm_cell(value)
    return int(value) if value is not None else None


def _to_float(value):
    value = _norm_cell(value)
    return float(value) if value is not None else None


def _to_bool(value):
    value = _lower_key(value)
    if value in ["yes", "true", "1", "y"]:
        return True
    if value in ["no", "false", "0", "n"]:
        return False
    return None


def _to_date(value):
    value = _norm_cell(value)
    if value is None or isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def _split_list(value):
    value = _norm_cell(value)
    if value is None:
        return None
    return [x.strip() for x in str(value).replace(";", ",").split(",") if x.strip()]


# ── Scoring helpers ───────────────────────────────────────────────────────────

SCORE_ADJUDICATION_THRESHOLD = 20  # pts variance → mandatory adjudication

def _compute_quality_tier(score: float) -> QualityTier | None:
    if score >= 90: return QualityTier.gold
    if score >= 80: return QualityTier.high_quality
    if score >= 60: return QualityTier.acceptable
    return None   # rejected


def _aggregate_reviews(study: Study, new_review: StudyReview) -> None:
    """
    Recompute final_score, score_variance, review_count and apply tier/status
    decision after a new review is saved. Mutates the study object in place.
    """
    all_scores = [float(r.total_score) for r in study.reviews]
    study.review_count   = len(all_scores)
    study.final_score    = round(sum(all_scores) / len(all_scores), 2)
    study.score_variance = round(max(all_scores) - min(all_scores), 2) if len(all_scores) > 1 else 0.0

    if study.review_count < 2:
        return   # need at least 2 reviews before any decision

    if study.score_variance > SCORE_ADJUDICATION_THRESHOLD:
        study.status = RecordStatus.adjudication
        return

    # Consensus reached — apply decision
    tier = _compute_quality_tier(study.final_score)
    if tier is not None:
        study.status       = RecordStatus.approved
        study.quality_tier = tier
    else:
        study.status = RecordStatus.rejected


def _can_view_study_detail(study: Study, current_user: User | None) -> bool:
    if study.status == RecordStatus.approved:
        return True
    if current_user is None:
        return False
    if current_user.role in [UserRole.admin, UserRole.superadmin, UserRole.reviewer]:
        return True
    return str(study.submitted_by) == str(current_user.id)


def _build_study_detail_response(study: Study, db: Session, lookup_mode: str | None = None) -> StudyDetailLookupResponse:
    countries = {r.id: r for r in db.query(RefCountry).all()}
    commodities = {r.id: r for r in db.query(RefCommodity).all()}
    toxins = {r.id: r for r in db.query(RefToxin).all()}
    methods = {r.id: r for r in db.query(RefMethod).all()}

    from app.schemas import SampleDetail, AnalysisSummary, ResultSummary

    samples_out = []
    for samp in study.samples:
        commodity = commodities.get(samp.commodity_id)
        country = countries.get(samp.country_id)
        analyses_out = []
        for analysis in samp.analyses:
            method = methods.get(analysis.method_id)
            lab_country = countries.get(analysis.lab_country_id)
            results_out = []
            for res in analysis.results:
                toxin = toxins.get(res.toxin_id)
                results_out.append(ResultSummary(
                    id=str(res.id), toxin_id=res.toxin_id,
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
                id=str(analysis.id), method_id=analysis.method_id,
                method_name=method.name if method else None,
                laboratory_name=analysis.laboratory_name,
                lab_country=lab_country.name if lab_country else None,
                analysis_year=analysis.analysis_year,
                is_accredited=analysis.is_accredited,
                accreditation_body=analysis.accreditation_body,
                recovery_pct=float(analysis.recovery_pct) if analysis.recovery_pct is not None else None,
                extraction_solvent=analysis.extraction_solvent,
                crm_used=analysis.crm_used, crm_name=analysis.crm_name,
                notes=analysis.notes, results=results_out,
            ))
        samples_out.append(SampleDetail(
            id=str(samp.id), accession_number=samp.accession_number,
            commodity_name=commodity.name if commodity else None,
            commodity_detail=samp.commodity_detail,
            country_name=country.name if country else None,
            region=samp.region, district=samp.district,
            latitude=float(samp.latitude) if samp.latitude is not None else None,
            longitude=float(samp.longitude) if samp.longitude is not None else None,
            geo_precision=samp.geo_precision.value if samp.geo_precision else None,
            food_chain_stage=samp.food_chain_stage.value if samp.food_chain_stage else None,
            food_chain_stage_other=samp.food_chain_stage_other,
            collection_year=samp.collection_year,
            collection_season=samp.collection_season.value if samp.collection_season else None,
            planting_date=samp.planting_date,
            harvest_date=samp.harvest_date,
            post_harvest_processing=samp.post_harvest_processing,
            crop_variety=samp.crop_variety,
            production_system=samp.production_system.value if samp.production_system else None,
            storage_type=samp.storage_type.value if samp.storage_type else None,
            storage_type_other=samp.storage_type_other,
            storage_duration_days=samp.storage_duration_days,
            moisture_content_pct=float(samp.moisture_content_pct) if samp.moisture_content_pct is not None else None,
            water_activity=float(samp.water_activity) if samp.water_activity is not None else None,
            mean_temp_c=float(samp.mean_temp_c) if samp.mean_temp_c is not None else None,
            mean_humidity_pct=float(samp.mean_humidity_pct) if samp.mean_humidity_pct is not None else None,
            is_composite=samp.is_composite, n_units_composited=samp.n_units_composited,
            sample_weight_g=float(samp.sample_weight_g) if samp.sample_weight_g is not None else None,
            irrigation_used=samp.irrigation_used,
            fungal_species=samp.fungal_species, ncbi_accessions=samp.ncbi_accessions,
            notes=samp.notes, analyses=analyses_out,
        ))

    submitter = study.submitted_by_user
    return StudyDetailLookupResponse(
        id=str(study.id), title=study.title,
        source_type=study.source_type.value, status=study.status.value,
        msa_number=study.msa_number, authors=study.authors,
        doi=study.doi, journal=study.journal, year=study.year,
        n_samples_declared=study.n_samples_declared, result_type=study.result_type,
        confidence_score=study.confidence_score, reviewer_notes=study.reviewer_notes,
        submitted_by_name=submitter.full_name if submitter else None,
        submitted_by_institution=submitter.institution if submitter else None,
        created_at=study.created_at, reviewed_at=study.reviewed_at,
        samples=samples_out, lookup_mode=lookup_mode,
    )


@router.get("/import-template.xlsx")
def download_xlsx_import_template(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    wb = Workbook()
    ws = wb.active
    ws.title = "Data"
    lists = wb.create_sheet("Lists")
    examples = wb.create_sheet("Examples")
    instructions = wb.create_sheet("Instructions")

    countries = db.query(RefCountry).filter(RefCountry.is_active == True).order_by(RefCountry.name).all()
    commodities = db.query(RefCommodity).filter(RefCommodity.is_active == True).order_by(RefCommodity.name).all()
    toxins = db.query(RefToxin).filter(RefToxin.is_active == True).order_by(RefToxin.abbreviation).all()
    methods = db.query(RefMethod).order_by(RefMethod.confidence_tier, RefMethod.abbreviation).all()

    list_values = {
        "countries": [c.name for c in countries],
        "commodities": [c.name for c in commodities],
        "toxins": [t.abbreviation for t in toxins],
        "methods": [m.abbreviation for m in methods],
        "food_chain_stage": [e.value for e in FoodChainStage],
        "geo_precision": [e.value for e in GeoPrecision],
        "season": [e.value for e in Season],
        "production_system": [e.value for e in ProdSystem],
        "storage_type": [e.value for e in StorageType],
        "unit": [e.value for e in ConcUnit],
        "below_lod": ["zero", "LOD/2", "LOD", "not_reported", "excluded"],
        "yes_no": ["yes", "no"],
    }

    for col_idx, (name, values) in enumerate(list_values.items(), start=1):
        lists.cell(row=1, column=col_idx, value=name)
        for row_idx, value in enumerate(values, start=2):
            lists.cell(row=row_idx, column=col_idx, value=value)
        lists.column_dimensions[lists.cell(row=1, column=col_idx).column_letter].width = 24
    lists.sheet_state = "hidden"

    ws.append(EXCEL_IMPORT_COLUMNS)
    header_fill = PatternFill("solid", fgColor="1F4E79")
    required_fill = PatternFill("solid", fgColor="9C2F2F")
    for cell in ws[1]:
        cell.font = Font(color="FFFFFF", bold=True)
        cell.fill = required_fill if cell.value in EXCEL_REQUIRED_COLUMNS else header_fill
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        if cell.value in EXCEL_REQUIRED_COLUMNS:
            cell.comment = Comment("Required. Do not leave blank on the first row for a sample or analysis block.", "MycoToxAtlas")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{ws.cell(row=1, column=len(EXCEL_IMPORT_COLUMNS)).coordinate}"

    column_widths = {
        "sample_key": 14, "analysis_key": 14, "country": 22, "commodity": 24,
        "food_chain_stage": 22, "post_harvest_processing": 30, "sample_notes": 28,
        "method": 18, "laboratory_name": 26, "analysis_notes": 28, "toxin": 14,
        "concentration_mean": 18,
    }
    for idx, name in enumerate(EXCEL_IMPORT_COLUMNS, start=1):
        ws.column_dimensions[ws.cell(row=1, column=idx).column_letter].width = column_widths.get(name, 16)

    validations = {
        "country": ("countries", len(list_values["countries"])),
        "commodity": ("commodities", len(list_values["commodities"])),
        "toxin": ("toxins", len(list_values["toxins"])),
        "method": ("methods", len(list_values["methods"])),
        "food_chain_stage": ("food_chain_stage", len(list_values["food_chain_stage"])),
        "geo_precision": ("geo_precision", len(list_values["geo_precision"])),
        "collection_season": ("season", len(list_values["season"])),
        "production_system": ("production_system", len(list_values["production_system"])),
        "storage_type": ("storage_type", len(list_values["storage_type"])),
        "unit": ("unit", len(list_values["unit"])),
        "below_lod_stored_as": ("below_lod", len(list_values["below_lod"])),
        "is_composite": ("yes_no", len(list_values["yes_no"])),
        "irrigation_used": ("yes_no", len(list_values["yes_no"])),
        "is_accredited": ("yes_no", len(list_values["yes_no"])),
        "crm_used": ("yes_no", len(list_values["yes_no"])),
    }
    list_col_lookup = {name: lists.cell(row=1, column=i).column_letter for i, name in enumerate(list_values.keys(), start=1)}
    for col_idx, header in enumerate(EXCEL_IMPORT_COLUMNS, start=1):
        if header not in validations:
            continue
        list_name, n_values = validations[header]
        col_letter = ws.cell(row=1, column=col_idx).column_letter
        source_col = list_col_lookup[list_name]
        dv = DataValidation(type="list", formula1=f"'Lists'!${source_col}$2:${source_col}${n_values + 1}", allow_blank=True)
        dv.error = "Choose a value from the dropdown list."
        dv.errorTitle = "Invalid option"
        ws.add_data_validation(dv)
        dv.add(f"{col_letter}2:{col_letter}1000")

    example_rows = [
        ["S1", "A1", "Nigeria", "Kano", "Gwale", 12.0022, 8.5920, "exact_gps", "Maize", None, "storage", None, "2024-01-10", 2024, "dry", "2023-05-01", "2024-01-20", "sun dried; ground; sorted", "Local maize", "smallholder", "warehouse", None, 90, 500, "no", None, 13.5, 0.67, 28.5, 72.1, "A. flavus; A. parasiticus", "CP012517; SAMN12345678", "yes", "Stored in bag", methods[0].abbreviation if methods else None, None, "NAFDAC National Laboratory", "Nigeria", 2024, "yes", "SADCAS", "yes", "FAPAS T2748", 82.5, "methanol/water", "Primary LC run", toxins[0].abbreviation if toxins else None, "ug_per_kg", "zero", 20, 5, 0.1, 0.05, 12.5, None, None, None, None],
        ["S1", "A1", None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, toxins[1].abbreviation if len(toxins) > 1 else None, "ug_per_kg", "LOD/2", 20, 2, 0.1, 0.05, 1.8, None, None, None, None],
        ["S1", "A2", None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, methods[1].abbreviation if len(methods) > 1 else (methods[0].abbreviation if methods else None), None, "Second laboratory", "Nigeria", 2024, "no", None, "no", None, None, None, "Confirmatory repeat", toxins[0].abbreviation if toxins else None, "ug_per_kg", "zero", 20, 4, 0.1, 0.05, 10.9, None, None, None, None],
    ]
    for row in example_rows:
        ws.append(row)

    instructions.append(["MycoToxAtlas Excel Import Template"])
    instructions.append(["Use the Data sheet for upload. Red headers are required for the first row of each sample or analysis block."])
    instructions.append(["Use sample_key to group rows for one physical sample. Use analysis_key to group rows for one analytical run under that sample."])
    instructions.append(["For additional toxin results from the same analysis, repeat sample_key and analysis_key and fill only result columns. Blank sample/analysis metadata carries forward within the same key."])
    instructions.append(["Dropdown columns are populated from the platform reference lists at download time."])
    instructions.column_dimensions["A"].width = 120
    for row in instructions.iter_rows():
        for cell in row:
            cell.alignment = Alignment(wrap_text=True)

    examples.append(EXCEL_IMPORT_COLUMNS)
    for row in example_rows:
        examples.append(row)
    examples.freeze_panes = "A2"
    for col_idx in range(1, len(EXCEL_IMPORT_COLUMNS) + 1):
        examples.column_dimensions[examples.cell(row=1, column=col_idx).column_letter].width = 16

    out = BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="mycotoxatlas-import-template.xlsx"'},
    )


@router.post("/{study_id}/import-xlsx", response_model=BulkIngestResponse)
async def import_xlsx(
    study_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin and str(study.submitted_by) != str(current_user.id):
        raise HTTPException(status_code=403, detail="Access denied")
    if not is_admin and study.status not in [RecordStatus.draft, RecordStatus.pending]:
        raise HTTPException(status_code=400, detail="Study is not editable")

    contents = await file.read()
    try:
        wb = load_workbook(BytesIO(contents), data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read Excel workbook: {exc}")
    if "Data" not in wb.sheetnames:
        raise HTTPException(status_code=400, detail="Workbook must contain a Data sheet")

    ws = wb["Data"]
    headers = [_lower_key(c.value) for c in ws[1]]
    col = {name: idx for idx, name in enumerate(headers)}
    missing_headers = [h for h in EXCEL_IMPORT_COLUMNS if h not in col]
    if missing_headers:
        raise HTTPException(status_code=400, detail=f"Template is missing columns: {', '.join(missing_headers[:8])}")

    countries = db.query(RefCountry).filter(RefCountry.is_active == True).all()
    commodities = db.query(RefCommodity).filter(RefCommodity.is_active == True).all()
    toxins = db.query(RefToxin).filter(RefToxin.is_active == True).all()
    methods = db.query(RefMethod).all()
    country_map = {k: c.id for c in countries for k in [c.name.lower(), c.iso2.lower(), c.iso3.lower()]}
    commodity_map = {_lower_key(c.name): c.id for c in commodities}
    toxin_map = {k: t.id for t in toxins for k in [_lower_key(t.name), _lower_key(t.abbreviation)]}
    method_map = {k: m.id for m in methods for k in [_lower_key(m.name), _lower_key(m.abbreviation), str(m.id)]}

    def row_value(row_values, name):
        return _norm_cell(row_values[col[name]]) if col[name] < len(row_values) else None

    grouped: dict[str, dict] = {}
    errors: list[BulkIngestError] = []
    active_sample = None
    active_analysis = None

    for excel_row_idx, cells in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if not any(_norm_cell(v) is not None for v in cells):
            continue
        sample_key = row_value(cells, "sample_key") or active_sample
        analysis_key = row_value(cells, "analysis_key") or active_analysis
        if not sample_key or not analysis_key:
            errors.append(BulkIngestError(row=excel_row_idx, reason="sample_key and analysis_key are required"))
            continue

        sample_key = str(sample_key)
        analysis_key = str(analysis_key)
        first_sample_row = sample_key != active_sample
        first_analysis_row = first_sample_row or analysis_key != active_analysis

        if first_sample_row:
            country_id = country_map.get(_lower_key(row_value(cells, "country")))
            commodity_id = commodity_map.get(_lower_key(row_value(cells, "commodity")))
            stage = row_value(cells, "food_chain_stage")
            if not country_id or not commodity_id or not stage:
                errors.append(BulkIngestError(row=excel_row_idx, reason="country, commodity, and food_chain_stage are required on the first sample row"))
                continue
            grouped[sample_key] = {
                "sample": {
                    "commodity_id": commodity_id,
                    "commodity_detail": row_value(cells, "commodity_detail"),
                    "country_id": country_id,
                    "region": row_value(cells, "region"),
                    "district": row_value(cells, "district"),
                    "latitude": _to_float(row_value(cells, "latitude")),
                    "longitude": _to_float(row_value(cells, "longitude")),
                    "geo_precision": row_value(cells, "geo_precision"),
                    "collection_date": _to_date(row_value(cells, "collection_date")),
                    "collection_year": _to_int(row_value(cells, "collection_year")),
                    "collection_season": row_value(cells, "collection_season"),
                    "planting_date": _to_date(row_value(cells, "planting_date")),
                    "harvest_date": _to_date(row_value(cells, "harvest_date")),
                    "post_harvest_processing": row_value(cells, "post_harvest_processing"),
                    "food_chain_stage": stage,
                    "food_chain_stage_other": row_value(cells, "food_chain_stage_other"),
                    "is_composite": _to_bool(row_value(cells, "is_composite")) or False,
                    "n_units_composited": _to_int(row_value(cells, "n_units_composited")),
                    "sample_weight_g": _to_float(row_value(cells, "sample_weight_g")),
                    "crop_variety": row_value(cells, "crop_variety"),
                    "production_system": row_value(cells, "production_system"),
                    "storage_type": row_value(cells, "storage_type"),
                    "storage_type_other": row_value(cells, "storage_type_other"),
                    "storage_duration_days": _to_int(row_value(cells, "storage_duration_days")),
                    "moisture_content_pct": _to_float(row_value(cells, "moisture_content_pct")),
                    "water_activity": _to_float(row_value(cells, "water_activity")),
                    "mean_temp_c": _to_float(row_value(cells, "mean_temp_c")),
                    "mean_humidity_pct": _to_float(row_value(cells, "mean_humidity_pct")),
                    "fungal_species": _split_list(row_value(cells, "fungal_species")),
                    "ncbi_accessions": _split_list(row_value(cells, "ncbi_accessions")),
                    "irrigation_used": _to_bool(row_value(cells, "irrigation_used")),
                    "notes": row_value(cells, "sample_notes"),
                },
                "analyses": {},
            }
            active_sample = sample_key
            active_analysis = None

        sample_group = grouped.get(sample_key)
        if not sample_group:
            errors.append(BulkIngestError(row=excel_row_idx, reason=f"sample_key '{sample_key}' has no valid sample metadata row"))
            continue

        if first_analysis_row:
            method_id = method_map.get(_lower_key(row_value(cells, "method")))
            if not method_id:
                errors.append(BulkIngestError(row=excel_row_idx, reason="method is required on the first analysis row"))
                continue
            sample_group["analyses"][analysis_key] = {
                "analysis": {
                    "method_id": method_id,
                    "method_other": row_value(cells, "method_other"),
                    "laboratory_name": row_value(cells, "laboratory_name"),
                    "lab_country_id": country_map.get(_lower_key(row_value(cells, "lab_country"))),
                    "is_accredited": _to_bool(row_value(cells, "is_accredited")),
                    "accreditation_body": row_value(cells, "accreditation_body"),
                    "extraction_solvent": row_value(cells, "extraction_solvent"),
                    "crm_used": _to_bool(row_value(cells, "crm_used")),
                    "crm_name": row_value(cells, "crm_name"),
                    "recovery_pct": _to_float(row_value(cells, "recovery_pct")),
                    "analysis_year": _to_int(row_value(cells, "analysis_year")),
                    "notes": row_value(cells, "analysis_notes"),
                },
                "results": [],
                "source_row": excel_row_idx,
            }
            active_analysis = analysis_key

        analysis_group = sample_group["analyses"].get(analysis_key)
        if not analysis_group:
            errors.append(BulkIngestError(row=excel_row_idx, reason=f"analysis_key '{analysis_key}' has no valid analysis metadata row"))
            continue

        toxin_id = toxin_map.get(_lower_key(row_value(cells, "toxin")))
        conc = _to_float(row_value(cells, "concentration_mean"))
        if not toxin_id or conc is None:
            errors.append(BulkIngestError(row=excel_row_idx, reason="toxin and concentration_mean are required for each result row"))
            continue
        analysis_group["results"].append({
            "toxin_id": toxin_id,
            "n_samples_tested": _to_int(row_value(cells, "n_samples_tested")),
            "n_samples_positive": _to_int(row_value(cells, "n_samples_positive")),
            "concentration_mean": conc,
            "concentration_median": _to_float(row_value(cells, "concentration_median")),
            "concentration_min": _to_float(row_value(cells, "concentration_min")),
            "concentration_max": _to_float(row_value(cells, "concentration_max")),
            "concentration_sd": _to_float(row_value(cells, "concentration_sd")),
            "lod": _to_float(row_value(cells, "lod")),
            "loq": _to_float(row_value(cells, "loq")),
            "unit": row_value(cells, "unit") or "ug_per_kg",
            "below_lod_stored_as": row_value(cells, "below_lod_stored_as") or "zero",
        })

    def safe_enum(cls, val):
        if val is None:
            return None
        try:
            return cls(val)
        except ValueError:
            return None

    created: list[BulkIngestCreated] = []
    total_requested = 0
    for sample_key, sample_group in grouped.items():
        try:
            s = sample_group["sample"]
            sample = Sample(
                study_id=study_id,
                commodity_id=s["commodity_id"],
                commodity_detail=s["commodity_detail"],
                country_id=s["country_id"],
                region=s["region"],
                district=s["district"],
                latitude=s["latitude"],
                longitude=s["longitude"],
                geo_precision=safe_enum(GeoPrecision, s["geo_precision"]),
                collection_date=s["collection_date"],
                collection_year=s["collection_year"],
                collection_season=safe_enum(Season, s["collection_season"]),
                planting_date=s["planting_date"],
                harvest_date=s["harvest_date"],
                post_harvest_processing=s["post_harvest_processing"],
                food_chain_stage=FoodChainStage(s["food_chain_stage"]),
                food_chain_stage_other=s["food_chain_stage_other"],
                is_composite=s["is_composite"],
                n_units_composited=s["n_units_composited"],
                sample_weight_g=s["sample_weight_g"],
                crop_variety=s["crop_variety"],
                production_system=safe_enum(ProdSystem, s["production_system"]),
                storage_type=safe_enum(StorageType, s["storage_type"]),
                storage_type_other=s["storage_type_other"],
                storage_duration_days=s["storage_duration_days"],
                moisture_content_pct=s["moisture_content_pct"],
                water_activity=s["water_activity"],
                mean_temp_c=s["mean_temp_c"],
                mean_humidity_pct=s["mean_humidity_pct"],
                fungal_species=s["fungal_species"],
                ncbi_accessions=s["ncbi_accessions"],
                irrigation_used=s["irrigation_used"],
                notes=s["notes"],
            )
            db.add(sample)
            db.flush()

            for analysis_key, analysis_group in sample_group["analyses"].items():
                total_requested += 1
                if not analysis_group["results"]:
                    errors.append(BulkIngestError(row=analysis_group["source_row"], reason=f"No results found for sample_key '{sample_key}' analysis_key '{analysis_key}'"))
                    continue
                a = analysis_group["analysis"]
                analysis = Analysis(sample_id=str(sample.id), **a)
                db.add(analysis)
                db.flush()
                result_ids = []
                for r in analysis_group["results"]:
                    pct = None
                    if r["n_samples_tested"] and r["n_samples_tested"] > 0 and r["n_samples_positive"] is not None:
                        pct = round((r["n_samples_positive"] / r["n_samples_tested"]) * 100, 2)
                    try:
                        unit = ConcUnit(r["unit"])
                    except ValueError:
                        unit = ConcUnit.ug_per_kg
                    result = Result(analysis_id=str(analysis.id), pct_positive=pct, unit=unit, **{k: v for k, v in r.items() if k != "unit"})
                    db.add(result)
                    db.flush()
                    result_ids.append(str(result.id))
                created.append(BulkIngestCreated(row=analysis_group["source_row"], sample_id=str(sample.id), analysis_id=str(analysis.id), result_ids=result_ids))
            db.commit()
        except Exception as exc:
            db.rollback()
            errors.append(BulkIngestError(row=0, reason=f"Failed to import sample_key '{sample_key}': {exc}"))

    return BulkIngestResponse(
        created=created,
        errors=errors,
        total_requested=total_requested,
        total_created=len(created),
    )


@router.get("/", response_model=list[StudyResponse])
def list_studies(
    status_filter: str = None,
    skip:  int = Query(default=0,   ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    q = db.query(Study)
    if current_user is None:
        q = q.filter(
            Study.status == RecordStatus.approved,
            (Study.is_embargoed.is_(False)) | (Study.embargo_until <= datetime.now(timezone.utc))
        )
    elif current_user.role in [UserRole.admin, UserRole.superadmin, UserRole.reviewer]:
        if status_filter:
            try:
                q = q.filter(Study.status == RecordStatus(status_filter))
            except ValueError:
                pass
    else:
        q = q.filter(
            (
                (Study.status == RecordStatus.approved) &
                ((Study.is_embargoed.is_(False)) | (Study.embargo_until <= datetime.now(timezone.utc)))
            )
            | (Study.submitted_by == current_user.id)
        )
        if status_filter:
            try:
                q = q.filter(Study.status == RecordStatus(status_filter))
            except ValueError:
                pass
    return q.order_by(Study.created_at.desc()).offset(skip).limit(limit).all()


@router.get("/mine", response_model=list[StudyResponse])
def list_my_studies(
    skip:  int = Query(default=0,   ge=0),
    limit: int = Query(default=200, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return all studies submitted by the current user, regardless of status."""
    return (
        db.query(Study)
        .filter(Study.submitted_by == str(current_user.id))
        .order_by(Study.created_at.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )


@router.get("/by-msa/{msa_number}/detail", response_model=StudyDetailLookupResponse)
def get_study_detail_by_msa(
    msa_number: str,
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    study = db.query(Study).filter(Study.msa_number == msa_number).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    if not _can_view_study_detail(study, current_user):
        raise HTTPException(status_code=403, detail="Access denied")
    return _build_study_detail_response(study, db, lookup_mode="msa")


@router.get("/{study_id}", response_model=StudyResponse)
def get_study(study_id: str, current_user: User = Depends(get_optional_user), db: Session = Depends(get_db)):
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    if not study.is_publicly_visible(current_user):
        if current_user is None:
            raise HTTPException(status_code=403, detail="Access denied")
        if str(study.submitted_by) != str(current_user.id) and \
           current_user.role not in [UserRole.admin, UserRole.superadmin, UserRole.reviewer]:
            raise HTTPException(status_code=403, detail="Access denied")
    return study


@router.post("/", response_model=StudyResponse)
def create_study(data: StudyCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        source = SourceType(data.source_type)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid source_type: {data.source_type}")
    try:
        status = RecordStatus(data.status) if data.status else RecordStatus.draft
        if status not in [RecordStatus.draft, RecordStatus.pending]:
            status = RecordStatus.draft
    except ValueError:
        status = RecordStatus.draft

    study = Study(
        submitted_by=str(current_user.id),
        source_type=source,
        status=status,
        title=data.title,
        authors=data.authors,
        doi=data.doi,
        journal=data.journal,
        year=data.year,
        n_samples_declared=data.n_samples_declared,
        result_type=data.result_type,
        is_embargoed=data.is_embargoed,
        embargo_until=data.embargo_until,
        embargo_reason=data.embargo_reason,
        embargo_created_at=datetime.now(timezone.utc) if data.is_embargoed else None,
        embargo_updated_at=datetime.now(timezone.utc) if data.is_embargoed else None,
    )
    if study.is_embargoed and (not study.embargo_until or study.embargo_until <= datetime.now(timezone.utc)):
        raise HTTPException(status_code=400, detail="Embargo end date must be in the future")
    db.add(study)
    if study.is_embargoed:
        db.add(
            StudyEmbargoAudit(
                study=study,
                actor_id=str(current_user.id),
                action="created",
                new_state={
                    "is_embargoed": True,
                    "embargo_until": study.embargo_until.isoformat() if study.embargo_until else None,
                    "embargo_reason": study.embargo_reason,
                },
                reason=study.embargo_reason,
            )
        )
    db.commit()
    db.refresh(study)
    return study


@router.patch("/{study_id}", response_model=StudyResponse)
def update_study(study_id: str, data: StudyCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    is_owner = str(study.submitted_by) == str(current_user.id)
    if not is_admin and not is_owner:
        raise HTTPException(status_code=403, detail="Access denied")
    if not is_admin and study.status not in [RecordStatus.draft, RecordStatus.pending]:
        raise HTTPException(status_code=400, detail="Cannot edit a study that is under review or approved")

    embargo_before = {
        "is_embargoed": bool(study.is_embargoed),
        "embargo_until": study.embargo_until.isoformat() if study.embargo_until else None,
        "embargo_reason": study.embargo_reason,
    }
    if data.source_type:
        try: study.source_type = SourceType(data.source_type)
        except ValueError: pass
    if data.status:
        try:
            new_status = RecordStatus(data.status)
            if is_admin or new_status in [RecordStatus.draft, RecordStatus.pending]:
                study.status = new_status
        except ValueError: pass
    if data.title   is not None: study.title              = data.title
    if data.authors is not None: study.authors            = data.authors
    if data.doi     is not None: study.doi                = data.doi
    if data.journal is not None: study.journal            = data.journal
    if data.year    is not None: study.year               = data.year
    if data.n_samples_declared is not None: study.n_samples_declared = data.n_samples_declared
    if data.result_type        is not None: study.result_type        = data.result_type
    if hasattr(data, "is_embargoed"):
        study.is_embargoed = data.is_embargoed
        study.embargo_updated_at = datetime.now(timezone.utc)
        if data.is_embargoed:
            if not data.embargo_until or data.embargo_until <= datetime.now(timezone.utc):
                raise HTTPException(status_code=400, detail="Embargo end date must be in the future")
            study.embargo_until = data.embargo_until
            study.embargo_reason = data.embargo_reason
            if not study.embargo_created_at:
                study.embargo_created_at = datetime.now(timezone.utc)
        else:
            study.embargo_until = None
            study.embargo_reason = None
    study.updated_at = datetime.now(timezone.utc)
    embargo_after = {
        "is_embargoed": bool(study.is_embargoed),
        "embargo_until": study.embargo_until.isoformat() if study.embargo_until else None,
        "embargo_reason": study.embargo_reason,
    }
    if embargo_before != embargo_after:
        if not embargo_before["is_embargoed"] and embargo_after["is_embargoed"]:
            action = "created"
        elif embargo_before["is_embargoed"] and not embargo_after["is_embargoed"]:
            action = "removed"
        else:
            action = "modified"
        db.add(
            StudyEmbargoAudit(
                study=study,
                actor_id=str(current_user.id),
                action=action,
                previous_state=embargo_before,
                new_state=embargo_after,
                reason=study.embargo_reason,
            )
        )

    refresh_user_score(db, current_user.id)
    db.commit()
    db.refresh(study)
    return study


@router.post("/{study_id}/approve", response_model=StudyApproveResponse)
def approve_study(
    study_id: str,
    approval: StudyApprove,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Admin override approval. Bypasses the normal review scoring flow.
    Requires an explicit rationale; logged in reviewer_notes for audit.
    Use sparingly — the primary approval path is POST /{study_id}/review.
    """
    if current_user.role not in [UserRole.admin, UserRole.superadmin]:
        raise HTTPException(status_code=403, detail="Admin access required for override approval")
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    study.status          = RecordStatus.approved
    study.reviewed_by     = str(current_user.id)
    study.reviewed_at     = datetime.utcnow()
    study.confidence_score= approval.confidence_score
    study.reviewer_notes  = f"[ADMIN OVERRIDE] {approval.rationale}"
    study.updated_at      = datetime.utcnow()
    assigned = assign_accession_numbers(db, study_id)
    msa      = assign_msa_number(db, study_id)

    refresh_user_score(db, str(study.submitted_by))

    db.commit()
    db.refresh(study)
    background_tasks.add_task(refresh_search_index_sync)
    approval_milestones = check_milestones_after_approval(
        db        = db,
        user_id   = str(study.submitted_by),
        user_name = study.submitted_by_user.full_name if study.submitted_by_user else "",
        study     = study,
    )
    db.commit()
    
    logger.info(f"Study override-approved: {study_id} by admin {current_user.id} — MSA: {msa}")
    return StudyApproveResponse(
        id=str(study.id),
        title=study.title,
        status=study.status.value,
        msa_number=msa,
        confidence_score=study.confidence_score,
        reviewer_notes=study.reviewer_notes,
        reviewed_at=study.reviewed_at,
        assigned_accessions=assigned,
    )



@router.post("/{study_id}/reject", response_model=StudyResponse)
def reject_study(study_id: str, rejection: StudyReject, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.role not in [UserRole.reviewer, UserRole.admin, UserRole.superadmin]:
        raise HTTPException(status_code=403, detail="Reviewer access required")
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    study.status        = RecordStatus.rejected
    study.reviewed_by   = str(current_user.id)
    study.reviewed_at   = datetime.utcnow()
    study.reviewer_notes= rejection.reviewer_notes
    study.updated_at    = datetime.utcnow()
    db.commit()
    db.refresh(study)
    return study


@router.get("/{study_id}/detail", response_model=StudyDetailLookupResponse)
def get_study_detail(
    study_id: str,
    current_user: User = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Full study detail with all samples, analyses, and results."""
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    if not _can_view_study_detail(study, current_user):
        raise HTTPException(status_code=403, detail="Access denied")
    return _build_study_detail_response(study, db, lookup_mode="id")


@router.post("/{study_id}/submit", response_model=StudySubmitResponse)
def submit_study(
    study_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Transition a draft study to pending for curator review.
    Validates that every sample has at least one toxin result.
    This is the only way to move a study from draft to pending.
    """
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin and str(study.submitted_by) != str(current_user.id):
        raise HTTPException(status_code=403, detail="Access denied")
    if study.status != RecordStatus.draft:
        raise HTTPException(
            status_code=400,
            detail=f"Only draft studies can be submitted (current status: {study.status.value})"
        )
    sample_count = db.query(Sample).filter(Sample.study_id == study_id).count()
    if sample_count == 0:
        raise HTTPException(status_code=400, detail="NO_SAMPLES: Cannot submit a study with no samples")

    # Hard gate: result_type must be set
    if not study.result_type:
        raise HTTPException(status_code=400, detail="NO_RESULT_TYPE: result_type must be set before submission")

    # Hard gate: no orphan analyses (analyses with zero results)
    analyses_without_results = (
        db.query(Analysis)
        .join(Sample, Sample.id == Analysis.sample_id)
        .outerjoin(Result, Result.analysis_id == Analysis.id)
        .filter(Sample.study_id == study_id)
        .group_by(Analysis.id)
        .having(func.count(Result.id) == 0)
        .all()
    )
    if analyses_without_results:
        raise HTTPException(
            status_code=400,
            detail=f"ORPHAN_ANALYSIS: {len(analyses_without_results)} analysis record(s) have no results"
        )

    # Hard gate: no orphan samples (samples with zero results — original check, kept)
    samples_without_results = (
        db.query(Sample)
        .outerjoin(Analysis, Analysis.sample_id == Sample.id)
        .outerjoin(Result,   Result.analysis_id == Analysis.id)
        .filter(Sample.study_id == study_id)
        .group_by(Sample.id)
        .having(func.count(Result.id) == 0)
        .all()
    )
    if samples_without_results:
        raise HTTPException(
            status_code=400,
            detail=(
                f"ORPHAN_SAMPLE: {len(samples_without_results)} sample(s) have no toxin results. "
                "All samples must have at least one result before submission."
            )
        )

    milestones = check_milestones_after_submission(
        db        = db,
        user_id   = str(current_user.id),
        user_name = current_user.full_name or "",
    )

    study.status     = RecordStatus.pending
    study.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(study)
    logger.info(f"Study submitted for review: {study_id} by {current_user.id}")
    return StudySubmitResponse(id=str(study.id), status=study.status.value, title=study.title,
            milestones_achieved= [m.__dict__ for m in milestones])


@router.post("/{study_id}/assign", response_model=StudyResponse)
def assign_reviewers(
    study_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Admin assigns the study to reviewers, transitioning it from pending → under_review.
    Reviewer assignment itself is handled outside this endpoint (e.g. email / notification
    system); this just locks the study into the review queue so its status is visible.
    """
    if current_user.role not in [UserRole.admin, UserRole.superadmin]:
        raise HTTPException(status_code=403, detail="Admin access required")
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    if study.status != RecordStatus.pending:
        raise HTTPException(
            status_code=400,
            detail=f"Only pending studies can be assigned (current: {study.status.value})"
        )
    study.status     = RecordStatus.under_review
    study.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(study)
    logger.info(f"Study assigned to review queue: {study_id} by admin {current_user.id}")
    return study


@router.post("/{study_id}/review", response_model=StudyReviewResponse)
def submit_review(
    study_id: str,
    data: StudyReviewSubmit,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Reviewer submits their independent scored checklist.
    - One submission per reviewer per study (enforced by DB unique constraint).
    - After ≥ 2 reviews: system computes final_score, score_variance, and either
      approves, rejects, or flags for adjudication automatically.
    """
    if current_user.role not in [UserRole.reviewer, UserRole.admin, UserRole.superadmin]:
        raise HTTPException(status_code=403, detail="Reviewer access required")

    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    if study.status not in [RecordStatus.under_review, RecordStatus.adjudication]:
        raise HTTPException(
            status_code=400,
            detail=f"Study is not open for review (current status: {study.status.value})"
        )

    # Check for duplicate review by this reviewer
    existing = db.query(StudyReview).filter(
        StudyReview.study_id   == study_id,
        StudyReview.reviewer_id == str(current_user.id)
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="You have already submitted a review for this study")

    # Compute total score: sum of layers + penalties, floored at 0
    layer_scores = {
        "layer_a": data.layer_a_structure,
        "layer_b": data.layer_b_method,
        "layer_c": data.layer_c_sample,
        "layer_d": data.layer_d_reporting,
        "layer_e": data.layer_e_traceability,
    }
    penalty_total = sum(data.penalties.values()) if data.penalties else 0
    raw_total     = sum(layer_scores.values()) + penalty_total
    total_score   = max(0.0, float(raw_total))

    review = StudyReview(
        study_id     = study_id,
        reviewer_id  = str(current_user.id),
        total_score  = total_score,
        layer_scores = layer_scores,
        penalties    = data.penalties,
        checklist    = data.checklist,
        flags        = data.flags,
        notes        = data.notes,
    )
    db.add(review)
    db.flush()   # populate review.id before aggregate reads study.reviews

    # Reload reviews relationship so _aggregate_reviews sees the new row
    db.refresh(study)
    _aggregate_reviews(study, review)

    # milestone
    approval_milestones: list[AchievedMilestone] = []

    if study.status == RecordStatus.approved:
        assign_accession_numbers(db, study_id)
        assign_msa_number(db, study_id)
        study.reviewed_at = datetime.utcnow()
        refresh_user_score(db, str(study.submitted_by))
        approval_milestones = check_milestones_after_approval(
                                db        = db,
                                user_id   = str(study.submitted_by),
                                user_name = study.submitted_by_user.full_name if study.submitted_by_user else "",
                                study     = study,
                                )

    db.commit()
    milestones = check_milestones_after_review(
    db        = db,
    user_id   = str(current_user.id),
    user_name = current_user.full_name or "",
    )                                               #trigger milestone
    db.refresh(review)
    logger.info(
        f"Review submitted: study={study_id} reviewer={current_user.id} "
        f"score={total_score} study_status={study.status.value}"
    )
    all_milestones = milestones + approval_milestones

    return StudyReviewResponse(
        id=str(review.id),
        study_id=str(review.study_id),
        reviewer_id=str(review.reviewer_id),
        total_score=float(review.total_score),
        layer_scores=review.layer_scores,
        penalties=review.penalties,
        flags=review.flags or [],
        notes=review.notes,
        submitted_at=review.submitted_at,
        milestones_achieved = [m.__dict__ for m in all_milestones],
    )

@router.post("/{study_id}/ingest", response_model=BulkIngestResponse)
def bulk_ingest(
    study_id: str,
    data: BulkIngestRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Bulk ingest samples, analyses, and toxin results.

    - Uses one outer database transaction for the entire import.
    - Uses a SAVEPOINT for each row so a failed row can be rolled back
      without affecting successfully processed rows.
    - Commits only once after all rows have been processed.
    - This avoids hundreds/thousands of individual commits.
    """

    study = db.query(Study).filter(Study.id == study_id).first()

    if not study:
        raise HTTPException(
            status_code=404,
            detail="Study not found",
        )

    is_admin = current_user.role in [
        UserRole.admin,
        UserRole.superadmin,
    ]

    if not is_admin and str(study.submitted_by) != str(current_user.id):
        raise HTTPException(
            status_code=403,
            detail="Access denied",
        )

    if not is_admin and study.status not in [
        RecordStatus.draft,
        RecordStatus.pending,
    ]:
        raise HTTPException(
            status_code=400,
            detail="Study is not editable",
        )

    def safe_enum(cls, val):
        if val is None:
            return None

        try:
            return cls(val)
        except ValueError:
            return None

    created_list: list[BulkIngestCreated] = []
    error_list: list[BulkIngestError] = []

    try:
        # ---------------------------------------------------------
        # ONE OUTER TRANSACTION
        # ---------------------------------------------------------
        with db.begin():

            for i, row in enumerate(data.samples):

                try:
                    # -------------------------------------------------
                    # SAVEPOINT FOR THIS ROW
                    #
                    # If this row fails, only this row is rolled back.
                    # Previously successful rows remain intact.
                    # -------------------------------------------------
                    with db.begin_nested():

                        # =============================================
                        # SAMPLE
                        # =============================================
                        s_data = row.sample

                        sample = Sample(
                            study_id=study_id,
                            commodity_id=s_data.commodity_id,
                            commodity_detail=s_data.commodity_detail,
                            country_id=s_data.country_id,
                            region=s_data.region,
                            district=s_data.district,
                            latitude=s_data.latitude,
                            longitude=s_data.longitude,
                            geo_precision=safe_enum(
                                GeoPrecision,
                                s_data.geo_precision,
                            ),
                            collection_date=s_data.collection_date,
                            collection_year=s_data.collection_year,
                            collection_season=safe_enum(
                                Season,
                                s_data.collection_season,
                            ),
                            planting_date=s_data.planting_date,
                            harvest_date=s_data.harvest_date,
                            post_harvest_processing=s_data.post_harvest_processing,
                            food_chain_stage=FoodChainStage(
                                s_data.food_chain_stage
                            ),
                            food_chain_stage_other=s_data.food_chain_stage_other,
                            is_composite=s_data.is_composite,
                            n_units_composited=s_data.n_units_composited,
                            sample_weight_g=s_data.sample_weight_g,
                            crop_variety=s_data.crop_variety,
                            production_system=safe_enum(
                                ProdSystem,
                                s_data.production_system,
                            ),
                            storage_type=safe_enum(
                                StorageType,
                                s_data.storage_type,
                            ),
                            storage_type_other=s_data.storage_type_other,
                            storage_duration_days=s_data.storage_duration_days,
                            moisture_content_pct=s_data.moisture_content_pct,
                            water_activity=s_data.water_activity,
                            mean_temp_c=s_data.mean_temp_c,
                            mean_humidity_pct=s_data.mean_humidity_pct,
                            fungal_species=s_data.fungal_species,
                            ncbi_accessions=s_data.ncbi_accessions,
                            irrigation_used=s_data.irrigation_used,
                            notes=s_data.notes,
                        )

                        db.add(sample)

                        # Needed to obtain sample.id
                        db.flush()

                        # =============================================
                        # ANALYSIS
                        # =============================================
                        a_data = row.analysis

                        analysis = Analysis(
                            sample_id=str(sample.id),
                            method_id=a_data.method_id,
                            method_other=a_data.method_other,
                            laboratory_name=a_data.laboratory_name,
                            lab_country_id=a_data.lab_country_id,
                            is_accredited=a_data.is_accredited,
                            accreditation_body=a_data.accreditation_body,
                            extraction_solvent=a_data.extraction_solvent,
                            crm_used=a_data.crm_used,
                            crm_name=a_data.crm_name,
                            recovery_pct=a_data.recovery_pct,
                            analysis_year=a_data.analysis_year,
                            notes=a_data.notes,
                        )

                        db.add(analysis)

                        # Needed to obtain analysis.id
                        db.flush()

                        # =============================================
                        # RESULTS
                        # =============================================
                        result_ids = []

                        for r_data in row.results:

                            pct = None

                            if (
                                r_data.n_samples_tested
                                and r_data.n_samples_tested > 0
                                and r_data.n_samples_positive is not None
                            ):
                                pct = round(
                                    (
                                        r_data.n_samples_positive
                                        / r_data.n_samples_tested
                                    ) * 100,
                                    2,
                                )

                            try:
                                unit = ConcUnit(r_data.unit)
                            except ValueError:
                                unit = ConcUnit.ug_per_kg

                            result = Result(
                                analysis_id=str(analysis.id),
                                toxin_id=r_data.toxin_id,
                                n_samples_tested=r_data.n_samples_tested,
                                n_samples_positive=r_data.n_samples_positive,
                                pct_positive=pct,
                                concentration_mean=r_data.concentration_mean,
                                concentration_median=r_data.concentration_median,
                                concentration_min=r_data.concentration_min,
                                concentration_max=r_data.concentration_max,
                                concentration_sd=r_data.concentration_sd,
                                lod=r_data.lod,
                                loq=r_data.loq,
                                unit=unit,
                                below_lod_stored_as=r_data.below_lod_stored_as,
                            )

                            db.add(result)

                            # Needed to obtain result.id
                            db.flush()

                            result_ids.append(str(result.id))

                        # ---------------------------------------------
                        # Only add to successful list AFTER the
                        # savepoint succeeds.
                        # ---------------------------------------------
                        created_list.append(
                            BulkIngestCreated(
                                row=i,
                                sample_id=str(sample.id),
                                analysis_id=str(analysis.id),
                                result_ids=result_ids,
                            )
                        )

                except Exception as e:

                    error_list.append(
                        BulkIngestError(
                            row=i,
                            reason=str(e),
                        )
                    )

                    logger.warning(
                        "bulk_ingest row %s failed for study %s: %s",
                        i,
                        study_id,
                        e,
                    )

        # ---------------------------------------------------------
        # IMPORTANT:
        # db.begin() commits ONCE here if everything reached this
        # point successfully.
        # ---------------------------------------------------------

    except Exception as e:

        # An unexpected failure outside an individual row.
        logger.exception(
            "Bulk ingest transaction failed for study %s",
            study_id,
        )

        raise HTTPException(
            status_code=500,
            detail="Bulk import failed. No changes were committed.",
        ) from e

    return BulkIngestResponse(
        created=created_list,
        errors=error_list,
        total_requested=len(data.samples),
        total_created=len(created_list),
    )


@router.delete("/{study_id}")
def delete_study(study_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    study = db.query(Study).filter(Study.id == study_id).first()
    if not study:
        raise HTTPException(status_code=404, detail="Study not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    is_owner = str(study.submitted_by) == str(current_user.id)
    if not is_admin and not is_owner:
        raise HTTPException(status_code=403, detail="Access denied")
    if not is_admin and study.status not in [RecordStatus.draft, RecordStatus.pending]:
        raise HTTPException(status_code=400, detail="Only draft or pending studies can be deleted by the owner")
    db.delete(study)
    db.commit()
    return {"message": "Study deleted"}
