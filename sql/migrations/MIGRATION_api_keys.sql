-- =============================================================================
-- MycotoxAtlas — API Key & Subscription Schema
-- Run after: MIGRATION_review_approval_v2.sql
-- =============================================================================

-- ── Enums ────────────────────────────────────────────────────────────────────

CREATE TYPE api_key_tier AS ENUM ('researcher', 'institutional');
CREATE TYPE api_key_status AS ENUM ('active', 'expired', 'revoked');
CREATE TYPE subscription_status AS ENUM ('active', 'expired', 'cancelled', 'pending');

-- ── API Keys ─────────────────────────────────────────────────────────────────

CREATE TABLE api_keys (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- The plain key is NEVER stored. Only the bcrypt hash.
    key_hash        TEXT NOT NULL UNIQUE,

    -- First 12 chars of the plain key, e.g. "mta_aB3xQ9..."
    -- Shown in dashboard so user can identify which key is which.
    key_prefix      VARCHAR(16) NOT NULL,

    tier            api_key_tier   NOT NULL,
    status          api_key_status NOT NULL DEFAULT 'active',

    -- Contact — not linked to users table intentionally.
    -- Buyer may not have a MycotoxAtlas account.
    email           VARCHAR(320) NOT NULL,
    organisation    TEXT,

    -- Lifecycle
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL,           -- created_at + 365 days
    last_used_at    TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    revoke_reason   TEXT,

    -- Usage counters (approximate — incremented async)
    total_requests  BIGINT NOT NULL DEFAULT 0,

    -- Selar reference — one order produces one key
    selar_order_id  TEXT NOT NULL UNIQUE,

    CONSTRAINT chk_expires_after_created CHECK (expires_at > created_at)
);

-- Indexes for middleware hot path
CREATE INDEX idx_api_keys_key_hash   ON api_keys (key_hash);
CREATE INDEX idx_api_keys_status     ON api_keys (status);
CREATE INDEX idx_api_keys_expires_at ON api_keys (expires_at);
CREATE INDEX idx_api_keys_email      ON api_keys (email);

COMMENT ON TABLE  api_keys               IS 'Public API keys issued after Selar payment';
COMMENT ON COLUMN api_keys.key_hash      IS 'bcrypt hash of the full plain key — never store plain';
COMMENT ON COLUMN api_keys.key_prefix    IS 'First 12 chars shown to user for key identification';
COMMENT ON COLUMN api_keys.selar_order_id IS 'Selar order ID — idempotency guard against duplicate webhooks';

-- ── Subscriptions ─────────────────────────────────────────────────────────────
-- One row per Selar payment event (initial + each renewal)

CREATE TABLE api_subscriptions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    api_key_id          UUID NOT NULL REFERENCES api_keys (id) ON DELETE CASCADE,

    -- Selar payment details
    selar_order_id      TEXT NOT NULL,
    selar_product_id    TEXT NOT NULL,
    amount_paid         NUMERIC(10, 2) NOT NULL,
    currency            VARCHAR(3) NOT NULL DEFAULT 'NGN',
    paid_at             TIMESTAMPTZ NOT NULL,

    -- Coverage window this payment grants
    period_start        TIMESTAMPTZ NOT NULL,
    period_end          TIMESTAMPTZ NOT NULL,

    status              subscription_status NOT NULL DEFAULT 'active',

    -- Raw webhook payload for audit trail
    webhook_payload     JSONB NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_period_order CHECK (period_end > period_start)
);

CREATE INDEX idx_api_subs_key_id        ON api_subscriptions (api_key_id);
CREATE INDEX idx_api_subs_selar_order   ON api_subscriptions (selar_order_id);
CREATE INDEX idx_api_subs_period_end    ON api_subscriptions (period_end);

COMMENT ON TABLE api_subscriptions IS 'One row per Selar payment — initial purchase and renewals';

-- ── Request Log ───────────────────────────────────────────────────────────────
-- High-volume table — partition by month in production if needed

CREATE TABLE api_request_log (
    id              BIGSERIAL PRIMARY KEY,
    api_key_id      UUID REFERENCES api_keys (id) ON DELETE SET NULL,  -- NULL = public/unauthenticated
    endpoint        VARCHAR(200) NOT NULL,
    method          VARCHAR(10)  NOT NULL DEFAULT 'GET',
    status_code     SMALLINT     NOT NULL,
    response_ms     INTEGER,                -- response time in milliseconds
    ip_hash         VARCHAR(64),            -- SHA-256 of IP — never store raw IP
    query_params    TEXT,                   -- sanitised query string for debugging
    logged_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_req_log_key_id    ON api_request_log (api_key_id);
CREATE INDEX idx_req_log_logged_at ON api_request_log (logged_at DESC);
CREATE INDEX idx_req_log_endpoint  ON api_request_log (endpoint);

COMMENT ON TABLE  api_request_log          IS 'API access log — rotate or partition monthly in production';
COMMENT ON COLUMN api_request_log.ip_hash  IS 'SHA-256 of remote IP — raw IP never stored (GDPR)';

-- ── Read-only DB user for public API ─────────────────────────────────────────
-- Run as superuser. Adjust username/password before executing.

-- CREATE USER mta_api_ro WITH PASSWORD 'CHANGE_ME';
-- GRANT CONNECT ON DATABASE mycotoxatlas TO mta_api_ro;
-- GRANT USAGE  ON SCHEMA public TO mta_api_ro;
-- GRANT SELECT ON
--     studies, samples, analyses, results,
--     ref_countries, ref_toxins, ref_commodities, ref_methods,
--     api_keys, api_subscriptions
-- TO mta_api_ro;
-- REVOKE ALL ON api_request_log FROM mta_api_ro;  -- log writes go via app user
