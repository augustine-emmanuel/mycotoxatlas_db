-- ============================================================
-- Migration: Add method_other to analyses table
-- Fixes: psycopg2.errors.UndefinedColumn: column "method_other"
--        of relation "analyses" does not exist
--
-- Run this against your existing database ONCE.
-- Safe to run on any database created from bootstrap.sql
-- before this column was added to the model.
--
-- If you are setting up a FRESH database, use the updated
-- bootstrap.sql instead — this column is already included there.
-- ============================================================

ALTER TABLE analyses
    ADD COLUMN IF NOT EXISTS method_other TEXT;

-- Verify
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'analyses' AND column_name = 'method_other'
    ) THEN
        RAISE NOTICE 'OK: method_other column exists on analyses';
    ELSE
        RAISE EXCEPTION 'FAILED: method_other column was not added';
    END IF;
END
$$;
