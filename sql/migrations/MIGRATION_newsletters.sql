-- Run this in Supabase SQL Editor for existing databases
-- (Already included in BOOTSTRAP_STANDALONE.sql for fresh installs)

ALTER TABLE samples ADD COLUMN IF NOT EXISTS ncbi_accessions TEXT[];
ALTER TABLE samples ADD COLUMN IF NOT EXISTS food_chain_stage_other TEXT;
ALTER TABLE samples ADD COLUMN IF NOT EXISTS storage_type_other TEXT;
ALTER TABLE analyses ADD COLUMN IF NOT EXISTS method_other TEXT;
ALTER TABLE ref_countries ADD COLUMN IF NOT EXISTS is_african BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE ref_countries SET is_african = TRUE WHERE iso2 IN (
  'DZ','AO','BJ','BW','BF','BI','CV','CM','CF','TD','KM','CG','CD',
  'CI','DJ','EG','GQ','ER','SZ','ET','GA','GM','GH','GN','GW','KE',
  'LS','LR','LY','MG','MW','ML','MR','MU','MA','MZ','NA','NE','NG',
  'RW','ST','SN','SL','SO','ZA','SS','SD','TZ','TG','TN','UG','ZM','ZW','SC'
);
CREATE TABLE IF NOT EXISTS newsletters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL, summary TEXT NOT NULL, body_html TEXT NOT NULL,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    is_published BOOLEAN NOT NULL DEFAULT FALSE, published_at TIMESTAMPTZ,
    email_sent BOOLEAN NOT NULL DEFAULT FALSE, email_sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
