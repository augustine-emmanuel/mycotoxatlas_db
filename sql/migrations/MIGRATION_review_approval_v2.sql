-- ─────────────────────────────────────────────────────────────────────────────
-- MTA Review & Approval v2.0 — Migration
-- Adds: quality_tier enum, study_reviews table, new columns on studies
-- Safe to run on existing database (all ADD IF NOT EXISTS / CREATE IF NOT EXISTS)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. New enum: quality_tier
DO $$ BEGIN
  CREATE TYPE quality_tier AS ENUM ('acceptable', 'high_quality', 'gold');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. Extend record_status with adjudication value
--    (under_review already exists and maps to in_review)
ALTER TYPE record_status ADD VALUE IF NOT EXISTS 'adjudication';

-- 3. New columns on studies table
ALTER TABLE studies
  ADD COLUMN IF NOT EXISTS final_score    NUMERIC(5, 2),
  ADD COLUMN IF NOT EXISTS quality_tier   quality_tier,
  ADD COLUMN IF NOT EXISTS review_count   INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS score_variance NUMERIC(5, 2);

-- 4. study_reviews table — one row per reviewer per study
CREATE TABLE IF NOT EXISTS study_reviews (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  study_id     UUID        NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  reviewer_id  UUID        NOT NULL REFERENCES users(id)   ON DELETE RESTRICT,
  total_score  NUMERIC(5, 2) NOT NULL,
  layer_scores JSONB       NOT NULL,   -- {layer_a, layer_b, layer_c, layer_d, layer_e}
  penalties    JSONB       NOT NULL DEFAULT '{}',
  checklist    JSONB       NOT NULL,
  flags        TEXT[]      NOT NULL DEFAULT '{}',
  notes        TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_one_review_per_reviewer UNIQUE (study_id, reviewer_id)
);

CREATE INDEX IF NOT EXISTS ix_study_reviews_study_id    ON study_reviews (study_id);
CREATE INDEX IF NOT EXISTS ix_study_reviews_reviewer_id ON study_reviews (reviewer_id);
