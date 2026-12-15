from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import RegulatoryLimit, User, UserRole, LimitType, ConcUnit, PopGroup
from app.security import require_roles
from app.schemas import RegulatoryLimitCreate, RegulatoryLimitResponse, RegulatoryLimitUpdate
from app.routers.users import get_current_user, get_optional_user

router = APIRouter()


@router.get("/", response_model=list[RegulatoryLimitResponse])
def list_limits(
    country_id: int = None,
    toxin_id: int = None,
    is_codex: bool = None,
    db: Session = Depends(get_db),
):
    q = db.query(RegulatoryLimit)
    if country_id is not None: q = q.filter(RegulatoryLimit.country_id == country_id)
    if toxin_id is not None:   q = q.filter(RegulatoryLimit.toxin_id == toxin_id)
    if is_codex is not None:   q = q.filter(RegulatoryLimit.is_codex == is_codex)
    return q.all()


@router.get("/map-data")
def map_data(toxin_id: int, db: Session = Depends(get_db)):
    limits = (
        db.query(RegulatoryLimit)
        .filter(RegulatoryLimit.toxin_id == toxin_id)
        .all()
    )
    return [
        {
            "country_id":  l.country_id,
            "limit_value": float(l.limit_value),
            "unit":        l.unit.value if l.unit else "ug_per_kg",
            "limit_type":  l.limit_type.value if l.limit_type else None,
            "is_codex":    l.is_codex,
        }
        for l in limits
    ]


@router.post("/", response_model=RegulatoryLimitResponse)
def create_limit(data: RegulatoryLimitCreate, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    limit = RegulatoryLimit(
        country_id      = data.country_id,
        toxin_id        = data.toxin_id,
        commodity_id    = data.commodity_id,
        limit_type      = LimitType(data.limit_type),
        population_group= PopGroup(data.population_group),
        limit_value     = data.limit_value,
        unit            = ConcUnit(data.unit),
        is_codex        = data.is_codex,
        source_document = data.source_document,
        effective_date  = data.effective_date,
        notes           = data.notes,
    )
    db.add(limit)
    db.commit()
    db.refresh(limit)
    return limit


@router.patch("/{limit_id}", response_model=RegulatoryLimitResponse)
def update_limit(
    limit_id: int,
    data: RegulatoryLimitUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)

    limit = db.query(RegulatoryLimit).filter(RegulatoryLimit.id == limit_id).first()
    if not limit:
        raise HTTPException(status_code=404, detail="Limit not found")

    payload = data.model_dump(exclude_unset=True)
    for field, value in payload.items():
        if field == "limit_type" and value is not None:
            setattr(limit, field, LimitType(value))
        elif field == "population_group" and value is not None:
            setattr(limit, field, PopGroup(value))
        elif field == "unit" and value is not None:
            setattr(limit, field, ConcUnit(value))
        else:
            setattr(limit, field, value)

    db.commit()
    db.refresh(limit)
    return limit


@router.delete("/{limit_id}")
def delete_limit(limit_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(current_user, UserRole.admin, UserRole.superadmin)
    limit = db.query(RegulatoryLimit).filter(RegulatoryLimit.id == limit_id).first()
    if not limit:
        raise HTTPException(status_code=404, detail="Limit not found")
    db.delete(limit)
    db.commit()
    return {"message": "Deleted"}
