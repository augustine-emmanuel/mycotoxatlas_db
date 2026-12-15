-- ─────────────────────────────────────────────────────────────────────────────
-- Milestone celebration system
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TYPE milestone_type AS ENUM (
    'study_submitted',
    'study_approved',
    'study_gold',
    'study_high_quality',
    'studies_count',        -- threshold: 3,5,10,15,20,50
    'samples_contributed',  -- threshold: 100,500,1000,5000
    'reviews_completed',    -- threshold: 1,10,25,50
    'leaderboard_top10',
    'streak_monthly'        -- threshold: months
);

CREATE TABLE IF NOT EXISTS user_milestones (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    milestone_type  milestone_type NOT NULL,
    milestone_value INTEGER     NOT NULL DEFAULT 1,  -- threshold value that was hit
    study_id        UUID        REFERENCES studies(id) ON DELETE SET NULL,  -- the triggering study (if any)
    achieved_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notified_inapp  BOOLEAN     NOT NULL DEFAULT FALSE,
    notified_email  BOOLEAN     NOT NULL DEFAULT FALSE,
    email_sent_at   TIMESTAMPTZ,

    -- Each threshold hit once per user
    CONSTRAINT uq_user_milestone UNIQUE (user_id, milestone_type, milestone_value)
);

CREATE INDEX IF NOT EXISTS ix_user_milestones_user_id      ON user_milestones (user_id);
CREATE INDEX IF NOT EXISTS ix_user_milestones_notified     ON user_milestones (notified_email) WHERE notified_email = FALSE;
CREATE INDEX IF NOT EXISTS ix_user_milestones_achieved_at  ON user_milestones (achieved_at DESC);
