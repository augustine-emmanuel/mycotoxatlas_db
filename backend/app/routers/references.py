from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import RefCountry, RefToxin, RefCommodity, RefMethod
from app.schemas import RefCountryResponse, RefToxinResponse, RefCommodityResponse, RefMethodResponse

router = APIRouter()

@router.get("/countries", response_model=list[RefCountryResponse])
def list_countries(db: Session = Depends(get_db)):
    return db.query(RefCountry).filter(RefCountry.is_active == True).order_by(RefCountry.name).all()

@router.get("/toxins", response_model=list[RefToxinResponse])
def list_toxins(db: Session = Depends(get_db)):
    return db.query(RefToxin).filter(RefToxin.is_active == True).order_by(RefToxin.abbreviation).all()

@router.get("/commodities", response_model=list[RefCommodityResponse])
def list_commodities(category: str = None, db: Session = Depends(get_db)):
    q = db.query(RefCommodity).filter(RefCommodity.is_active == True)
    if category:
        q = q.filter(RefCommodity.category == category)
    return q.order_by(RefCommodity.category, RefCommodity.name).all()

@router.get("/methods", response_model=list[RefMethodResponse])
def list_methods(db: Session = Depends(get_db)):
    return db.query(RefMethod).order_by(RefMethod.confidence_tier, RefMethod.abbreviation).all()
