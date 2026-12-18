-- =====================================================================
-- 008_patient_documents_upgrade.sql
-- Some databases already had an older patient_documents table
-- (document_name, document_type, file_url) before 006, so 006's
-- CREATE TABLE IF NOT EXISTS kept it and the chart queries failed
-- ("column r.name does not exist"). This upgrades such a table in place
-- to the columns the API uses. Nothing is dropped.
-- On a database where 006 created the table, every step does nothing.
-- Idempotent: safe to run more than once.
-- =====================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'patient_documents' AND column_name = 'document_name')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'patient_documents' AND column_name = 'name') THEN
    ALTER TABLE patient_documents RENAME COLUMN document_name TO name;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'patient_documents' AND column_name = 'document_type')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'patient_documents' AND column_name = 'content_type') THEN
    ALTER TABLE patient_documents RENAME COLUMN document_type TO content_type;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'patient_documents' AND column_name = 'file_url')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'patient_documents' AND column_name = 'blob_url') THEN
    ALTER TABLE patient_documents RENAME COLUMN file_url TO blob_url;
  END IF;
END $$;

-- Columns the old table never had. Nullable, so any old rows stay valid; uploads always fill them.
ALTER TABLE patient_documents ADD COLUMN IF NOT EXISTS blob_pathname VARCHAR(500);
ALTER TABLE patient_documents ADD COLUMN IF NOT EXISTS size_bytes INTEGER;
