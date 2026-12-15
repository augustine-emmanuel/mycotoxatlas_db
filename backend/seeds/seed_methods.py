"""Seed analytical methods by confidence tier"""

from app.models import RefMethod
from sqlalchemy.orm import Session


def seed_methods(db: Session):
    """Populate RefMethod table with analytical techniques"""
    
    methods = [
        # Tier 1 - Confirmatory/Reference Methods (highest confidence)
        {"name": "Liquid Chromatography-Mass Spectrometry/Mass Spectrometry", "abbreviation": "LC-MS/MS", "category": "chromatography", "confidence_tier": 1},
        {"name": "Gas Chromatography-Mass Spectrometry", "abbreviation": "GC-MS", "category": "chromatography", "confidence_tier": 1},
        {"name": "Ultra-High-Performance Liquid Chromatography-Fluorescence Detector", "abbreviation": "UHPLC-FLD", "category": "chromatography", "confidence_tier": 1},
        
        # Tier 2 - Quantitative Methods
        {"name": "High-Performance Liquid Chromatography-Fluorescence Detector", "abbreviation": "HPLC-FLD", "category": "chromatography", "confidence_tier": 2},
        {"name": "High-Performance Liquid Chromatography-UV Detector", "abbreviation": "HPLC-UV", "category": "chromatography", "confidence_tier": 2},
        {"name": "Enzyme-Linked Immunosorbent Assay", "abbreviation": "ELISA", "category": "immunoassay", "confidence_tier": 2},
        {"name": "Gas Chromatography-Flame Ionization Detector", "abbreviation": "GC-FID", "category": "chromatography", "confidence_tier": 2},
        
        # Tier 3 - Screening/Presumptive Methods
        {"name": "Lateral Flow Immunochromatographic Assay", "abbreviation": "LFIA", "category": "immunoassay", "confidence_tier": 3},
        {"name": "Thin Layer Chromatography", "abbreviation": "TLC", "category": "chromatography", "confidence_tier": 3},
        {"name": "Near-Infrared Reflectance Spectroscopy", "abbreviation": "NIRS", "category": "spectroscopy", "confidence_tier": 3},
        
        # Tier 4 - Rapid/Preliminary Tests (lowest confidence)
        {"name": "Rapid Immunochromatographic Test Strip", "abbreviation": "Rapid Test", "category": "immunoassay", "confidence_tier": 4},
        {"name": "Field Fluorescence Detection", "abbreviation": "Field Fluor", "category": "spectroscopy", "confidence_tier": 4},
    ]
    
    for method_data in methods:
        existing = db.query(RefMethod).filter(RefMethod.abbreviation == method_data["abbreviation"]).first()
        if not existing:
            method = RefMethod(**method_data)
            db.add(method)
    
    db.commit()
