-- Migration: add planting/harvest/post-harvest metadata to samples
-- Safe to run multiple times.

ALTER TABLE samples
  ADD COLUMN IF NOT EXISTS planting_date DATE,
  ADD COLUMN IF NOT EXISTS harvest_date DATE,
  ADD COLUMN IF NOT EXISTS post_harvest_processing TEXT;

COMMENT ON COLUMN samples.planting_date IS
  'Optional planting date for field-grown crops.';

COMMENT ON COLUMN samples.harvest_date IS
  'Optional harvest date for field-grown crops.';

COMMENT ON COLUMN samples.post_harvest_processing IS
  'Free-text post-harvest processing description such as drying, sun drying, grinding, sorting, or milling.';
