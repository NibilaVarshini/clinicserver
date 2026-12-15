-- =====================================================================
-- 003_consultations_prescriptions.sql
-- Objects required by the consultation / prescription / medicine module.
-- Idempotent: safe to run more than once. Existing tables (consultations,
-- patient_vitals, medicines, prescriptions, prescription_items) are only
-- ALTERed, never recreated. No unique constraints are added to existing
-- data, so rows already in the database cannot make this migration fail.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. consultations: physiotherapy mobility assessment, revision counter,
--    completion time and who created / last changed the record.
-- ---------------------------------------------------------------------
ALTER TABLE consultations
  ADD COLUMN IF NOT EXISTS mobility_assessment JSONB,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(user_id);

-- ---------------------------------------------------------------------
-- 2. consultation_versions: once a consultation is Completed, every edit
--    stores the replaced version here. The consultation keeps its ID, so
--    prescriptions, vitals and treatment plans stay linked.
--    One row = the full content of `version`, plus who replaced it, when
--    and why.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS consultation_versions (
  id              BIGSERIAL PRIMARY KEY,
  consultation_id BIGINT NOT NULL REFERENCES consultations(consultation_id),
  version         INTEGER NOT NULL,
  snapshot        JSONB NOT NULL,
  revision_reason TEXT,
  changed_by      BIGINT REFERENCES users(user_id),
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT consultation_versions_consultation_version_key UNIQUE (consultation_id, version)
);

-- ---------------------------------------------------------------------
-- 3. prescriptions: revision counter and audit columns.
-- ---------------------------------------------------------------------
ALTER TABLE prescriptions
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES users(user_id);

-- ---------------------------------------------------------------------
-- 4. prescription_versions: same idea as consultation_versions; the
--    snapshot includes the medicine items.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prescription_versions (
  id              BIGSERIAL PRIMARY KEY,
  prescription_id BIGINT NOT NULL REFERENCES prescriptions(prescription_id),
  version         INTEGER NOT NULL,
  snapshot        JSONB NOT NULL,
  revision_reason TEXT,
  changed_by      BIGINT REFERENCES users(user_id),
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT prescription_versions_prescription_version_key UNIQUE (prescription_id, version)
);

-- ---------------------------------------------------------------------
-- 5. medicines: category (used by the app) and last-change time.
-- ---------------------------------------------------------------------
ALTER TABLE medicines
  ADD COLUMN IF NOT EXISTS category VARCHAR(100),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------
-- 6. Indexes for scoped lists, look-ups and history.
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_consultations_patient ON consultations (patient_id);
CREATE INDEX IF NOT EXISTS idx_consultations_doctor ON consultations (doctor_id);
CREATE INDEX IF NOT EXISTS idx_consultation_versions_consultation ON consultation_versions (consultation_id);
CREATE INDEX IF NOT EXISTS idx_patient_vitals_consultation ON patient_vitals (consultation_id);

CREATE INDEX IF NOT EXISTS idx_prescriptions_consultation ON prescriptions (consultation_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient ON prescriptions (patient_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_doctor ON prescriptions (doctor_id);
CREATE INDEX IF NOT EXISTS idx_prescription_items_prescription ON prescription_items (prescription_id);
CREATE INDEX IF NOT EXISTS idx_prescription_versions_prescription ON prescription_versions (prescription_id);

CREATE INDEX IF NOT EXISTS idx_medicines_lower_name ON medicines (LOWER(medicine_name));
