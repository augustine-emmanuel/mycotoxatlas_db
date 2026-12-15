-- ============================================================
-- Migration: Add ncbi_accessions to samples table
-- Run this in Supabase SQL Editor if upgrading an existing database
-- (Do NOT run if using BOOTSTRAP_STANDALONE.sql on a fresh database)
-- ============================================================

ALTER TABLE samples
ADD COLUMN IF NOT EXISTS ncbi_accessions TEXT[];

COMMENT ON COLUMN samples.ncbi_accessions IS
  'NCBI GenBank / WGS / BioSample accession number(s) for identified fungal strains. '
  'Each entry links to https://www.ncbi.nlm.nih.gov/search/all/?term={accession}';
