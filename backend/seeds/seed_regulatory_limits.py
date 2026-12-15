"""Seed regulatory limits from Codex and priority African countries"""

from app.models import RegulatoryLimit, RefCountry, RefToxin, RefCommodity, LimitType, PopGroup, ConcUnit
from sqlalchemy.orm import Session


def seed_regulatory_limits(db: Session):
    """Populate regulatory limits for Codex and 10 priority countries"""
    
    # Get reference data
    countries_dict = {c.iso2: c.id for c in db.query(RefCountry).all()}
    toxins_dict = {t.abbreviation: t.id for t in db.query(RefToxin).all()}
    commodities_dict = {c.name: c.id for c in db.query(RefCommodity).all()}
    
    # Codex Alimentarius limits (global, no country)
    codex_limits = [
        # AFB1
        {"toxin": "AFB1", "commodity": "Groundnut", "limit_value": 15.0, "limit_type": LimitType.human_food, "is_codex": True},
        {"toxin": "AFB1", "commodity": "Peanut", "limit_value": 15.0, "limit_type": LimitType.human_food, "is_codex": True},
        {"toxin": "AFB1", "commodity": "Maize", "limit_value": 5.0, "limit_type": LimitType.human_food, "is_codex": True},
        
        # DON
        {"toxin": "DON", "commodity": "Wheat", "limit_value": 1.75, "limit_type": LimitType.human_food, "is_codex": True},
        {"toxin": "DON", "commodity": "Maize", "limit_value": 1.1, "limit_type": LimitType.human_food, "is_codex": True},
    ]
    
    for limit_data in codex_limits:
        toxin_id = toxins_dict.get(limit_data["toxin"])
        commodity_id = commodities_dict.get(limit_data["commodity"])
        
        if toxin_id and commodity_id:
            existing = db.query(RegulatoryLimit).filter(
                RegulatoryLimit.toxin_id == toxin_id,
                RegulatoryLimit.commodity_id == commodity_id,
                RegulatoryLimit.is_codex == True
            ).first()
            
            if not existing:
                limit = RegulatoryLimit(
                    toxin_id=toxin_id,
                    commodity_id=commodity_id,
                    limit_value=limit_data["limit_value"],
                    limit_type=limit_data["limit_type"],
                    is_codex=True,
                    source_document="Codex Alimentarius"
                )
                db.add(limit)
    
    # National limits for priority countries
    national_limits = [
        # Nigeria
        {"country": "NG", "toxin": "AFB1", "commodity": "Groundnut", "limit_value": 4.0},
        {"country": "NG", "toxin": "AFB1", "commodity": "Maize", "limit_value": 5.0},
        
        # Kenya
        {"country": "KE", "toxin": "AFB1", "commodity": "Groundnut", "limit_value": 5.0},
        {"country": "KE", "toxin": "AFB1", "commodity": "Maize", "limit_value": 10.0},
        
        # South Africa
        {"country": "ZA", "toxin": "AFB1", "commodity": "Groundnut", "limit_value": 5.0},
        {"country": "ZA", "toxin": "FB1", "commodity": "Maize", "limit_value": 1.0},
        
        # Ghana
        {"country": "GH", "toxin": "AFB1", "commodity": "Groundnut", "limit_value": 5.0},
        
        # Egypt
        {"country": "EG", "toxin": "AFB1", "commodity": "Groundnut", "limit_value": 4.0},
        
        # Morocco
        {"country": "MA", "toxin": "AFB1", "commodity": "Groundnut", "limit_value": 5.0},
    ]
    
    for limit_data in national_limits:
        country_id = countries_dict.get(limit_data["country"])
        toxin_id = toxins_dict.get(limit_data["toxin"])
        commodity_id = commodities_dict.get(limit_data["commodity"])
        
        if country_id and toxin_id and commodity_id:
            existing = db.query(RegulatoryLimit).filter(
                RegulatoryLimit.country_id == country_id,
                RegulatoryLimit.toxin_id == toxin_id,
                RegulatoryLimit.commodity_id == commodity_id
            ).first()
            
            if not existing:
                limit = RegulatoryLimit(
                    country_id=country_id,
                    toxin_id=toxin_id,
                    commodity_id=commodity_id,
                    limit_value=limit_data["limit_value"],
                    limit_type=LimitType.human_food,
                    is_codex=False,
                    source_document=f"National Standards - {limit_data['country']}"
                )
                db.add(limit)
    
    db.commit()
