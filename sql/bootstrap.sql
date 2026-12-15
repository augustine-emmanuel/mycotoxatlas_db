-- ============================================================
-- MycoToxAtlas — Standalone Bootstrap (no auth.users FK)
-- This version does NOT require Supabase Auth.
-- Users are managed entirely by the application with password_hash.
-- Run AFTER RESET_DATABASE.sql
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Enums
DO $$ BEGIN CREATE TYPE user_role AS ENUM ('public','researcher','reviewer','admin','superadmin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE source_type AS ENUM ('peer_reviewed','grey_literature','thesis','conference','direct_submission','government_report'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE record_status AS ENUM ('draft','pending','under_review','approved','rejected','flagged'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE food_chain_stage AS ENUM ('pre_harvest','at_harvest','post_harvest_farm','storage','processing','wholesale','retail','consumer','animal_feed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE geo_precision AS ENUM ('exact_gps','village','district','region','country_centroid'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE season AS ENUM ('dry','wet','harvest','post_harvest','unknown'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE prod_system AS ENUM ('subsistence','smallholder','commercial','unknown'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE storage_type AS ENUM ('open_sack','hermetic_bag','metal_silo','warehouse','traditional_granary','refrigerated','none','unknown'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE conc_unit AS ENUM ('ug_per_kg','mg_per_kg','ng_per_g','ng_per_ml','ug_per_L'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE limit_type AS ENUM ('human_food','animal_feed','infant_formula','processed_food','raw_commodity'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE pop_group AS ENUM ('general','infants','young_children','immunocompromised'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Reference tables
CREATE TABLE IF NOT EXISTS ref_countries (
    id        SERIAL      PRIMARY KEY,
    name      TEXT        NOT NULL,
    iso2      CHAR(2)     NOT NULL,
    iso3      CHAR(3)     NOT NULL,
    un_region TEXT,
    au_region TEXT,
    is_active BOOLEAN     NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_countries_name UNIQUE (name),
    CONSTRAINT uq_countries_iso2 UNIQUE (iso2),
    CONSTRAINT uq_countries_iso3 UNIQUE (iso3)
);

CREATE TABLE IF NOT EXISTS ref_toxins (
    id                  SERIAL  PRIMARY KEY,
    name                TEXT    NOT NULL,
    abbreviation        TEXT    NOT NULL,
    group_name          TEXT,
    producing_fungi     TEXT[],
    cas_number          TEXT,
    iarc_classification TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_toxins_name  UNIQUE (name),
    CONSTRAINT uq_toxins_abbr  UNIQUE (abbreviation)
);

CREATE TABLE IF NOT EXISTS ref_commodities (
    id         SERIAL  PRIMARY KEY,
    name       TEXT    NOT NULL,
    category   TEXT    NOT NULL,
    codex_code TEXT,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_commodities_name UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS ref_methods (
    id              SERIAL   PRIMARY KEY,
    name            TEXT     NOT NULL,
    abbreviation    TEXT     NOT NULL,
    category        TEXT     NOT NULL,
    confidence_tier SMALLINT NOT NULL,
    CONSTRAINT uq_methods_name UNIQUE (name),
    CONSTRAINT uq_methods_abbr UNIQUE (abbreviation),
    CONSTRAINT chk_methods_tier CHECK (confidence_tier BETWEEN 1 AND 4)
);

-- Users — standalone (no FK to auth.users)
CREATE TABLE IF NOT EXISTS users (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT        NOT NULL,
    password_hash TEXT        NOT NULL,
    role          user_role   NOT NULL DEFAULT 'researcher',
    full_name     TEXT        NOT NULL,
    institution   TEXT,
    country_id    INT         REFERENCES ref_countries(id) ON DELETE SET NULL,
    orcid_id      TEXT,
    bio           TEXT,
    is_verified   BOOLEAN     NOT NULL DEFAULT FALSE,
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
    newsletter_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
    show_on_leaderboard BOOLEAN NOT NULL DEFAULT FALSE,
    verified_at   TIMESTAMPTZ,
    accepted_terms_at TIMESTAMPTZ,
    verification_token_hash TEXT,
    verification_sent_at TIMESTAMPTZ,
    password_reset_token_hash TEXT,
    password_reset_sent_at TIMESTAMPTZ,
    password_reset_expires_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ,
    CONSTRAINT uq_users_email UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS studies (
    id               UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    submitted_by     UUID          NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reviewed_by      UUID          REFERENCES users(id) ON DELETE SET NULL,
    source_type      source_type   NOT NULL,
    status           record_status NOT NULL DEFAULT 'pending',
    title            TEXT          NOT NULL,
    authors          TEXT[],
    doi              TEXT,
    journal          TEXT,
    year             SMALLINT,
    pdf_file_path    TEXT,
    confidence_score SMALLINT,
    reviewer_notes   TEXT,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    reviewed_at      TIMESTAMPTZ,
    CONSTRAINT uq_studies_doi UNIQUE (doi)
);

CREATE TABLE IF NOT EXISTS samples (
    id                    UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
    study_id              UUID             NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
    commodity_id          INT              NOT NULL REFERENCES ref_commodities(id),
    commodity_detail      TEXT,
    country_id            INT              NOT NULL REFERENCES ref_countries(id),
    region                TEXT,
    district              TEXT,
    latitude              NUMERIC(9,6),
    longitude             NUMERIC(9,6),
    geo_precision         geo_precision,
    collection_date       DATE,
    collection_year       SMALLINT,
    collection_season     season,
    planting_date         DATE,
    harvest_date          DATE,
    post_harvest_processing TEXT,
    food_chain_stage      food_chain_stage NOT NULL,
    is_composite          BOOLEAN          NOT NULL DEFAULT FALSE,
    n_units_composited    INT,
    sample_weight_g       NUMERIC(10,2),
    crop_variety          TEXT,
    production_system     prod_system,
    storage_type          storage_type,
    storage_duration_days INT,
    moisture_content_pct  NUMERIC(5,2),
    water_activity        NUMERIC(4,3),
    mean_temp_c           NUMERIC(5,2),
    mean_humidity_pct     NUMERIC(5,2),
    fungal_species        TEXT[],
    irrigation_used       BOOLEAN,
    notes                 TEXT,
    created_at            TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analyses (
    id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    sample_id          UUID        NOT NULL REFERENCES samples(id) ON DELETE CASCADE,
    method_id          INT         NOT NULL REFERENCES ref_methods(id),
    method_other       TEXT,
    laboratory_name    TEXT,
    lab_country_id     INT         REFERENCES ref_countries(id),
    is_accredited      BOOLEAN,
    accreditation_body TEXT,
    extraction_solvent TEXT,
    cleanup_method     TEXT,
    crm_used           BOOLEAN,
    crm_name           TEXT,
    recovery_pct       NUMERIC(5,2),
    analysis_year      SMALLINT,
    notes              TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS results (
    id                     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_id            UUID        NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    toxin_id               INT         NOT NULL REFERENCES ref_toxins(id),
    n_samples_tested       INT,
    n_samples_positive     INT,
    pct_positive           NUMERIC(5,2),
    concentration_mean     NUMERIC(12,4),
    concentration_median   NUMERIC(12,4),
    concentration_min      NUMERIC(12,4),
    concentration_max      NUMERIC(12,4),
    concentration_sd       NUMERIC(12,4),
    lod                    NUMERIC(10,4),
    loq                    NUMERIC(10,4),
    unit                   conc_unit   NOT NULL DEFAULT 'ug_per_kg',
    below_lod_stored_as    TEXT        NOT NULL DEFAULT 'zero',
    exceeds_national_limit BOOLEAN,
    exceeds_codex_limit    BOOLEAN,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_results_analysis_toxin UNIQUE (analysis_id, toxin_id)
);

CREATE TABLE IF NOT EXISTS regulatory_limits (
    id               SERIAL        PRIMARY KEY,
    country_id       INT           REFERENCES ref_countries(id),
    toxin_id         INT           NOT NULL REFERENCES ref_toxins(id),
    commodity_id     INT           REFERENCES ref_commodities(id),
    limit_type       limit_type    NOT NULL,
    population_group pop_group     NOT NULL DEFAULT 'general',
    limit_value      NUMERIC(10,2) NOT NULL,
    unit             conc_unit     NOT NULL DEFAULT 'ug_per_kg',
    is_codex         BOOLEAN       NOT NULL DEFAULT FALSE,
    source_document  TEXT,
    effective_date   DATE,
    notes            TEXT,
    last_updated     DATE,
    CONSTRAINT uq_reg_limits UNIQUE (country_id, toxin_id, commodity_id, limit_type, population_group)
);

CREATE TABLE IF NOT EXISTS audit_log (
    id         BIGSERIAL   PRIMARY KEY,
    table_name TEXT        NOT NULL,
    record_id  TEXT        NOT NULL,
    action     TEXT        NOT NULL,
    old_data   JSONB,
    new_data   JSONB,
    changed_by UUID        REFERENCES users(id) ON DELETE SET NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_samples_country   ON samples(country_id);
CREATE INDEX IF NOT EXISTS idx_samples_commodity ON samples(commodity_id);
CREATE INDEX IF NOT EXISTS idx_samples_study     ON samples(study_id);
CREATE INDEX IF NOT EXISTS idx_results_toxin     ON results(toxin_id);
CREATE INDEX IF NOT EXISTS idx_results_analysis  ON results(analysis_id);
CREATE INDEX IF NOT EXISTS idx_studies_status    ON studies(status);
CREATE INDEX IF NOT EXISTS idx_studies_submitter ON studies(submitted_by);
CREATE INDEX IF NOT EXISTS idx_reglimits_lookup  ON regulatory_limits(country_id, toxin_id);
CREATE INDEX IF NOT EXISTS idx_studies_title_trgm ON studies USING GIN (title gin_trgm_ops);

-- Auto-update updated_at trigger
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END; $$;

DO $$ BEGIN CREATE TRIGGER trg_users_updated_at    BEFORE UPDATE ON users    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at(); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TRIGGER trg_studies_updated_at  BEFORE UPDATE ON studies  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at(); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TRIGGER trg_samples_updated_at  BEFORE UPDATE ON samples  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at(); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TRIGGER trg_analyses_updated_at BEFORE UPDATE ON analyses FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at(); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TRIGGER trg_results_updated_at  BEFORE UPDATE ON results  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at(); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Auto-compute pct_positive
CREATE OR REPLACE FUNCTION fn_compute_pct_positive()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.n_samples_tested IS NOT NULL AND NEW.n_samples_tested > 0 AND NEW.n_samples_positive IS NOT NULL THEN
    NEW.pct_positive = ROUND((NEW.n_samples_positive::NUMERIC / NEW.n_samples_tested::NUMERIC) * 100, 2);
  END IF;
  RETURN NEW;
END; $$;

DO $$ BEGIN CREATE TRIGGER trg_results_pct BEFORE INSERT OR UPDATE ON results FOR EACH ROW EXECUTE FUNCTION fn_compute_pct_positive(); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

SELECT 'Bootstrap complete. Run: python -m seeds.seed_runner' AS status;

-- ── Accession number support ─────────────────────────────────────────────────
ALTER TABLE samples ADD COLUMN IF NOT EXISTS accession_number TEXT UNIQUE;
CREATE INDEX IF NOT EXISTS idx_samples_accession ON samples(accession_number);

ALTER TABLE users ADD COLUMN IF NOT EXISTS show_on_leaderboard BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS accession_counters (
    id           SERIAL      PRIMARY KEY,
    country_iso2 CHAR(2)     NOT NULL,
    year_month   CHAR(6)     NOT NULL,  -- YYYYMM
    last_seq     INTEGER     NOT NULL DEFAULT 0,
    CONSTRAINT uq_accession_counter UNIQUE (country_iso2, year_month)
);

SELECT 'Accession + leaderboard columns added' AS status;

-- ── Newsletters ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS newsletters (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    title         TEXT        NOT NULL,
    summary       TEXT        NOT NULL,
    body_html     TEXT        NOT NULL,
    author_id     UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    is_published  BOOLEAN     NOT NULL DEFAULT FALSE,
    published_at  TIMESTAMPTZ,
    email_sent    BOOLEAN     NOT NULL DEFAULT FALSE,
    email_sent_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_newsletters_published
    ON newsletters(is_published, published_at DESC);
COMMENT ON TABLE newsletters IS 'Admin-authored newsletters shown on homepage and optionally emailed';



-- Migration: add submission metadata to studies
-- Adds n_samples_declared (how many samples the submitter declared upfront)
-- and result_type ('individual' or 'aggregated') so wizard state survives
-- page refresh and edit sessions.
-- Safe to run multiple times (IF NOT EXISTS / DO $$ guards).

ALTER TABLE studies
  ADD COLUMN IF NOT EXISTS n_samples_declared SMALLINT,
  ADD COLUMN IF NOT EXISTS result_type TEXT
    CHECK (result_type IN ('individual', 'aggregated'));

COMMENT ON COLUMN studies.n_samples_declared IS
  'Number of physical samples declared by the submitter in Step 1. '
  'For aggregated studies this is the population N that underpins the reported statistics.';

COMMENT ON COLUMN studies.result_type IS
  'individual = each sample measured and reported separately. '
  'aggregated = only group statistics (mean/SD) reported across the study population.';
