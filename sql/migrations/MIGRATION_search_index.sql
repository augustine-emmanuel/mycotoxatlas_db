-- =============================================================================
-- MycotoxAtlas — Full-Text Search Index (Supabase-compatible)
-- Identical to MIGRATION_search_index.sql except:
--   • GENERATED ALWAYS AS columns replaced by BEFORE triggers
--     (Supabase rejects non-immutable generation expressions)
--   • Everything else — indexes, materialized views, refresh logic — unchanged
-- Requires: pg_trgm extension
-- Run after: MIGRATION_api_keys.sql
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ── Studies: plain column + trigger ──────────────────────────────────────────

ALTER TABLE studies
    ADD COLUMN IF NOT EXISTS search_vector tsvector;

CREATE OR REPLACE FUNCTION fn_studies_search_vector()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('english', coalesce(NEW.title, '')),   'A') ||
        setweight(to_tsvector('english', coalesce(
            array_to_string(NEW.authors, ' '), '')),                  'D') ||
        setweight(to_tsvector('english', coalesce(NEW.doi, '')),     'C') ||
        setweight(to_tsvector('english', coalesce(NEW.journal, '')), 'D');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_studies_search_vector ON studies;
CREATE TRIGGER trg_studies_search_vector
    BEFORE INSERT OR UPDATE ON studies
    FOR EACH ROW EXECUTE FUNCTION fn_studies_search_vector();

-- Backfill existing rows
UPDATE studies SET
    search_vector =
        setweight(to_tsvector('english', coalesce(title, '')),   'A') ||
        setweight(to_tsvector('english', coalesce(
            array_to_string(authors, ' '), '')),                  'D') ||
        setweight(to_tsvector('english', coalesce(doi, '')),     'C') ||
        setweight(to_tsvector('english', coalesce(journal, '')), 'D');

CREATE INDEX IF NOT EXISTS idx_studies_search_fts
    ON studies USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_studies_msa_trgm
    ON studies USING GIN (msa_number gin_trgm_ops);

COMMENT ON COLUMN studies.search_vector IS
    'Auto-maintained FTS vector (trigger) — title(A), doi(C), authors/journal(D)';

-- ── Samples: plain column + trigger ──────────────────────────────────────────

ALTER TABLE samples
    ADD COLUMN IF NOT EXISTS search_vector tsvector;

CREATE OR REPLACE FUNCTION fn_samples_search_vector()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.search_vector :=
        setweight(to_tsvector('english', coalesce(NEW.accession_number, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(NEW.region, '')),           'B') ||
        setweight(to_tsvector('english', coalesce(NEW.district, '')),         'B') ||
        setweight(to_tsvector('english', coalesce(NEW.commodity_detail, '')), 'C') ||
        setweight(to_tsvector('english', coalesce(
            array_to_string(NEW.fungal_species, ' '), '')),                   'C') ||
        setweight(to_tsvector('english', coalesce(
            array_to_string(NEW.ncbi_accessions, ' '), '')),                  'D');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_samples_search_vector ON samples;
CREATE TRIGGER trg_samples_search_vector
    BEFORE INSERT OR UPDATE ON samples
    FOR EACH ROW EXECUTE FUNCTION fn_samples_search_vector();

-- Backfill existing rows
UPDATE samples SET
    search_vector =
        setweight(to_tsvector('english', coalesce(accession_number, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(region, '')),           'B') ||
        setweight(to_tsvector('english', coalesce(district, '')),         'B') ||
        setweight(to_tsvector('english', coalesce(commodity_detail, '')), 'C') ||
        setweight(to_tsvector('english', coalesce(
            array_to_string(fungal_species, ' '), '')),                   'C') ||
        setweight(to_tsvector('english', coalesce(
            array_to_string(ncbi_accessions, ' '), '')),                  'D');

CREATE INDEX IF NOT EXISTS idx_samples_search_fts
    ON samples USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_samples_accession_trgm
    ON samples USING GIN (accession_number gin_trgm_ops);

COMMENT ON COLUMN samples.search_vector IS
    'Auto-maintained FTS vector (trigger) — accession(A), region/district(B), commodity_detail/fungi(C)';

-- ── Everything below is unchanged from the original migration ─────────────────

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_search_index AS

    SELECT
        'study'                         AS entity_type,
        s.id::text                      AS entity_id,
        s.msa_number                    AS accession,
        s.title                         AS display_title,
        s.doi,
        s.year                          AS publication_year,
        s.source_type::text             AS source_type,
        s.quality_tier::text            AS quality_tier,
        s.final_score,
        NULL::text                      AS mta_number,
        NULL::text                      AS country_iso2,
        NULL::text                      AS country_name,
        NULL::text                      AS mycotoxin_name,
        NULL::text                      AS mycotoxin_abbr,
        NULL::text                      AS commodity_name,
        NULL::text                      AS commodity_category,
        s.search_vector                 AS search_vector
    FROM studies s
    WHERE s.status = 'approved'
      AND (s.is_embargoed IS FALSE OR s.embargo_until <= NOW())

    UNION ALL

    SELECT
        'occurrence'                    AS entity_type,
        sa.id::text                     AS entity_id,
        sa.accession_number             AS accession,
        concat_ws(', ',
            c.name,
            rc.name,
            sa.collection_year::text
        )                               AS display_title,
        st.doi,
        st.year                         AS publication_year,
        st.source_type::text            AS source_type,
        st.quality_tier::text           AS quality_tier,
        st.final_score,
        sa.accession_number             AS mta_number,
        rc.iso2                         AS country_iso2,
        rc.name                         AS country_name,
        NULL::text                      AS mycotoxin_name,
        NULL::text                      AS mycotoxin_abbr,
        c.name                          AS commodity_name,
        c.category                      AS commodity_category,
        sa.search_vector                AS search_vector
    FROM samples sa
    JOIN studies      st ON st.id = sa.study_id
    JOIN ref_countries rc ON rc.id = sa.country_id
    JOIN ref_commodities c  ON  c.id = sa.commodity_id
    WHERE st.status = 'approved'
      AND (st.is_embargoed IS FALSE OR st.embargo_until <= NOW())

WITH DATA;

CREATE INDEX IF NOT EXISTS idx_mv_search_fts
    ON mv_search_index USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_mv_search_entity_type
    ON mv_search_index (entity_type);

CREATE INDEX IF NOT EXISTS idx_mv_search_country
    ON mv_search_index (country_iso2);

CREATE INDEX IF NOT EXISTS idx_mv_search_accession_trgm
    ON mv_search_index USING GIN (accession gin_trgm_ops);

COMMENT ON MATERIALIZED VIEW mv_search_index IS
    'Federated search surface across approved studies and occurrences.
     Refresh after study approval: REFRESH MATERIALIZED VIEW CONCURRENTLY mv_search_index;
     Requires unique index for CONCURRENTLY — add if refresh becomes async.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_search_pk
    ON mv_search_index (entity_type, entity_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_autocomplete AS

    SELECT 'mycotoxin'   AS category, name  AS label, abbreviation AS sublabel FROM ref_toxins      WHERE is_active
    UNION ALL
    SELECT 'mycotoxin',               abbreviation, name                        FROM ref_toxins      WHERE is_active
    UNION ALL
    SELECT 'commodity',               name,  category                           FROM ref_commodities WHERE is_active
    UNION ALL
    SELECT 'country',                 name,  iso2                               FROM ref_countries   WHERE is_active
    UNION ALL
    SELECT 'msa',                     msa_number, title                         FROM studies
    WHERE status = 'approved' AND msa_number IS NOT NULL
      AND (is_embargoed IS FALSE OR embargo_until <= NOW())

WITH DATA;

CREATE INDEX IF NOT EXISTS idx_autocomplete_label_trgm
    ON mv_autocomplete USING GIN (label gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_autocomplete_category
    ON mv_autocomplete (category);

COMMENT ON MATERIALIZED VIEW mv_autocomplete IS
    'Pre-joined surface for /api/v1/search/suggest — refresh alongside mv_search_index';