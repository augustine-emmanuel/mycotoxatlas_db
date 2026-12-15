"""
Seed Runner — populates the database with reference data.
Run ONCE after BOOTSTRAP_STANDALONE.sql has been executed in Supabase.

Usage:
    python -m seeds.seed_runner
"""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import SessionLocal, check_db_connection
from seeds import seed_countries, seed_toxins, seed_commodities, seed_methods, seed_regulatory_limits
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def run_all_seeds():
    logger.info("=== MycoToxAtlas — Database Seeding ===")

    # Verify connection before starting
    logger.info("Verifying database connection...")
    check_db_connection()

    db = SessionLocal()
    try:
        logger.info("Seeding countries (54 AU member states)...")
        seed_countries.seed_countries(db)

        logger.info("Seeding mycotoxins (37)...")
        seed_toxins.seed_toxins(db)

        logger.info("Seeding commodities (103)...")
        seed_commodities.seed_commodities(db)

        logger.info("Seeding analytical methods (25)...")
        seed_methods.seed_methods(db)

        logger.info("Seeding regulatory limits (Codex + 10 countries)...")
        seed_regulatory_limits.seed_regulatory_limits(db)

        logger.info("=== Seeding complete ===")

    except Exception as e:
        logger.error(f"Seeding failed: {e}")
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    run_all_seeds()
