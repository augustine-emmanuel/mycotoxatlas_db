from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import Analysis, Sample, Study, User, UserRole, RecordStatus, RefMethod
from app.schemas import AnalysisCreate, AnalysisResponse
from app.routers.users import get_current_user

router = APIRouter()


@router.post("/", response_model=AnalysisResponse)
def create_analysis(data: AnalysisCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sample = db.query(Sample).filter(Sample.id == data.sample_id).first()
    if not sample:
        raise HTTPException(status_code=404, detail="Sample not found")
    study = db.query(Study).filter(Study.id == sample.study_id).first()
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin and str(study.submitted_by) != str(current_user.id):
        raise HTTPException(status_code=403, detail="Access denied")

    analysis = Analysis(
        sample_id         = data.sample_id,
        method_id         = data.method_id,
        method_other      = data.method_other,
        laboratory_name   = data.laboratory_name,
        lab_country_id    = data.lab_country_id,
        is_accredited     = data.is_accredited,
        accreditation_body= data.accreditation_body,
        extraction_solvent= data.extraction_solvent,
        crm_used          = data.crm_used,
        crm_name          = data.crm_name,
        recovery_pct      = data.recovery_pct,
        analysis_year     = data.analysis_year,
        notes             = data.notes,
    )
    db.add(analysis)
    db.commit()
    db.refresh(analysis)
    return analysis


@router.delete("/{analysis_id}")
def delete_analysis(analysis_id: str, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    analysis = db.query(Analysis).filter(Analysis.id == analysis_id).first()
    if not analysis:
        raise HTTPException(status_code=404, detail="Analysis not found")
    is_admin = current_user.role in [UserRole.admin, UserRole.superadmin]
    if not is_admin:
        sample = db.query(Sample).filter(Sample.id == analysis.sample_id).first()
        study  = db.query(Study).filter(Study.id == sample.study_id).first()
        if str(study.submitted_by) != str(current_user.id):
            raise HTTPException(status_code=403, detail="Access denied")
    db.delete(analysis)
    db.commit()
    return {"message": "Analysis deleted"}
