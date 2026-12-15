-- Migration: MSA (Mycotoxin Study Archive) accession numbers
-- Adds a study-level identifier (MSA-YYYY-NNNN) assigned on approval,
-- plus a global annual counter table.
-- Safe to run multiple times.

CREATE TABLE IF NOT EXISTS msa_counters (
    id       SERIAL   PRIMARY KEY,
    year     CHAR(4)  NOT NULL UNIQUE,
    last_seq INTEGER  NOT NULL DEFAULT 0
);

ALTER TABLE studies
    ADD COLUMN IF NOT EXISTS msa_number TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_studies_msa ON studies(msa_number);

COMMENT ON COLUMN studies.msa_number IS
    'Mycotoxin Study Archive number, e.g. MSA-2025-0012. '
    'Assigned automatically when a study is approved by a curator.';
