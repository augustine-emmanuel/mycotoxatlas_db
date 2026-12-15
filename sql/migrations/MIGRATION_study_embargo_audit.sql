-- =============================================================================
-- MycoToxAtlas study embargo lifecycle audit trail
-- =============================================================================

CREATE TABLE IF NOT EXISTS study_embargo_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    study_id UUID NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(20) NOT NULL,
    previous_state JSONB,
    new_state JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_study_embargo_audit_study_id
    ON study_embargo_audit (study_id);

CREATE INDEX IF NOT EXISTS idx_study_embargo_audit_created_at
    ON study_embargo_audit (created_at DESC);
