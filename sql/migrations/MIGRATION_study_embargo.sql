ALTER TABLE studies
    ADD COLUMN IF NOT EXISTS is_embargoed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS embargo_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS embargo_reason TEXT,
    ADD COLUMN IF NOT EXISTS embargo_created_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS embargo_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_studies_embargo_until
    ON studies (embargo_until);

