-- =====================================================================
-- 007_patient_note_edits.sql
-- Clinical notes become editable (PUT /patients/:patientId/notes/:noteId):
-- who last changed a note and when.
-- Idempotent: safe to run more than once.
-- =====================================================================

ALTER TABLE patient_notes ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(user_id);
ALTER TABLE patient_notes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP;
