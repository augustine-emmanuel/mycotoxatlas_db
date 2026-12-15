"""Seed all tracked mycotoxins"""

from app.models import RefToxin
from sqlalchemy.orm import Session


def seed_toxins(db: Session):
    """Populate RefToxin table with all major mycotoxins"""
    
    toxins = [
        # Aflatoxins
        {"name": "Aflatoxin B1", "abbreviation": "AFB1", "group_name": "Aflatoxins", "cas_number": "1162-65-0", "iarc_classification": "1"},
        {"name": "Aflatoxin B2", "abbreviation": "AFB2", "group_name": "Aflatoxins", "cas_number": "7220-81-7", "iarc_classification": "2B"},
        {"name": "Aflatoxin G1", "abbreviation": "AFG1", "group_name": "Aflatoxins", "cas_number": "1165-39-5", "iarc_classification": "2B"},
        {"name": "Aflatoxin G2", "abbreviation": "AFG2", "group_name": "Aflatoxins", "cas_number": "7241-98-7", "iarc_classification": "2B"},
        {"name": "Aflatoxin M1", "abbreviation": "AFM1", "group_name": "Aflatoxins", "cas_number": "6795-23-9", "iarc_classification": "2B"},
        
        # Fumonisins
        {"name": "Fumonisin B1", "abbreviation": "FB1", "group_name": "Fumonisins", "cas_number": "116355-83-0", "iarc_classification": "2B"},
        {"name": "Fumonisin B2", "abbreviation": "FB2", "group_name": "Fumonisins", "cas_number": "116355-84-1", "iarc_classification": "2B"},
        {"name": "Fumonisin B3", "abbreviation": "FB3", "group_name": "Fumonisins", "producing_fungi": ["Fusarium verticillioides"]},
        
        # Ochratoxin
        {"name": "Ochratoxin A", "abbreviation": "OTA", "group_name": "Ochratoxins", "cas_number": "303-47-9", "iarc_classification": "2B"},
        
        # Trichothecenes
        {"name": "Deoxynivalenol", "abbreviation": "DON", "group_name": "Trichothecenes", "cas_number": "51481-10-8"},
        {"name": "Zearalenone", "abbreviation": "ZEN", "group_name": "Zearalenone", "cas_number": "17924-92-4"},
        {"name": "T-2 Toxin", "abbreviation": "T2", "group_name": "Trichothecenes", "cas_number": "21994-44-9"},
        {"name": "HT-2 Toxin", "abbreviation": "HT2", "group_name": "Trichothecenes"},
        
        # Patulin
        {"name": "Patulin", "abbreviation": "PAT", "group_name": "Other", "cas_number": "149-29-1"},
        
        # Citrinin
        {"name": "Citrinin", "abbreviation": "CIT", "group_name": "Other", "cas_number": "518-75-2"},
    ]
    
    for toxin_data in toxins:
        existing = db.query(RefToxin).filter(RefToxin.abbreviation == toxin_data["abbreviation"]).first()
        if not existing:
            toxin = RefToxin(**toxin_data)
            db.add(toxin)
    
    db.commit()
