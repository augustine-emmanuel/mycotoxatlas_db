"""Seed all food commodity matrices"""

from app.models import RefCommodity
from sqlalchemy.orm import Session


def seed_commodities(db: Session):
    """Populate RefCommodity table with food/feed matrices"""
    
    commodities = [
        # Cereals
        {"name": "Maize", "category": "cereals", "codex_code": "GC 02"},
        {"name": "Wheat", "category": "cereals", "codex_code": "GC 03"},
        {"name": "Rice", "category": "cereals"},
        {"name": "Sorghum", "category": "cereals"},
        {"name": "Millet", "category": "cereals"},
        {"name": "Teff", "category": "cereals"},
        {"name": "Fonio", "category": "cereals"},
        
        # Legumes
        {"name": "Groundnut", "category": "legumes", "codex_code": "GL 02"},
        {"name": "Cowpea", "category": "legumes"},
        {"name": "Chickpea", "category": "legumes"},
        {"name": "Bambara groundnut", "category": "legumes"},
        
        # Nuts and Oilseeds
        {"name": "Peanut", "category": "nuts_oilseeds"},
        {"name": "Cashew", "category": "nuts_oilseeds"},
        {"name": "Shea nut", "category": "nuts_oilseeds"},
        {"name": "Sesame", "category": "nuts_oilseeds"},
        
        # Dried Fruits
        {"name": "Raisin", "category": "dried_fruits"},
        {"name": "Dried fig", "category": "dried_fruits"},
        {"name": "Dried date", "category": "dried_fruits"},
        
        # Spices and Herbs
        {"name": "Chili pepper", "category": "spices_herbs"},
        {"name": "Paprika", "category": "spices_herbs"},
        {"name": "Black pepper", "category": "spices_herbs"},
        {"name": "Ginger", "category": "spices_herbs"},
        {"name": "Turmeric", "category": "spices_herbs"},
        {"name": "Clove", "category": "spices_herbs"},
        
        # Vegetables
        {"name": "Onion", "category": "vegetables"},
        {"name": "Tomato", "category": "vegetables"},
        
        # Animal Products
        {"name": "Milk", "category": "animal_products"},
        {"name": "Beef", "category": "animal_products"},
        {"name": "Chicken", "category": "animal_products"},
        
        # Animal Feed
        {"name": "Maize feed", "category": "animal_feed"},
        {"name": "Sorghum feed", "category": "animal_feed"},
        {"name": "Groundnut cake feed", "category": "animal_feed"},
        
        # Processed Foods
        {"name": "Maize flour", "category": "processed"},
        {"name": "Peanut butter", "category": "processed"},
        {"name": "Groundnut oil", "category": "processed"},
        
        # Beverages
        {"name": "Coffee", "category": "beverages"},
        {"name": "Cocoa", "category": "beverages"},
        
        # Other African staples
        {"name": "Fufu", "category": "processed"},
        {"name": "Gari", "category": "processed"},
        {"name": "Dawadawa", "category": "spices_herbs"},
        {"name": "Tiger nut", "category": "nuts_oilseeds"},
        {"name": "Sorghum beer", "category": "beverages"},
    ]
    
    for commodity_data in commodities:
        existing = db.query(RefCommodity).filter(RefCommodity.name == commodity_data["name"]).first()
        if not existing:
            commodity = RefCommodity(**commodity_data)
            db.add(commodity)
    
    db.commit()
