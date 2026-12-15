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
