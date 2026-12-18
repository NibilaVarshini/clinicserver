-- =====================================================================
-- 006_patient_chart.sql
-- Patient chart for the doctor screens: allergies and medical history on
-- the patient record, the structured physiotherapy assessment (one JSONB
-- document per patient), re-evaluations, follow-ups, clinical notes and
-- medical documents (files stored in Vercel Blob).
-- Idempotent: safe to run more than once.
--
-- The shape of patient_assessments.data is validated in
-- src/validators/patient-chart.validator.js.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. patient_profiles: allergies and past conditions. Arrays, never NULL.
-- ---------------------------------------------------------------------
ALTER TABLE patient_profiles ADD COLUMN IF NOT EXISTS allergies TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE patient_profiles ADD COLUMN IF NOT EXISTS medical_history TEXT[] NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------------
-- 2. patient_assessments: one row per patient. version is incremented on
--    every update (optimistic locking via expected_version).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_assessments (
  assessment_id BIGSERIAL PRIMARY KEY,
  patient_id    BIGINT NOT NULL UNIQUE REFERENCES patient_profiles(patient_id),
  data          JSONB NOT NULL DEFAULT '{}',
  version       INTEGER NOT NULL DEFAULT 1,
  created_by    BIGINT REFERENCES users(user_id),
  updated_by    BIGINT REFERENCES users(user_id),
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 3. patient_reevaluations: periodic re-assessments, shown as a table in
--    date order.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_reevaluations (
  reevaluation_id   BIGSERIAL PRIMARY KEY,
  patient_id        BIGINT NOT NULL REFERENCES patient_profiles(patient_id),
  reevaluation_date DATE NOT NULL,
  pain_score        SMALLINT,
  findings          VARCHAR(2000) NOT NULL,
  plan              VARCHAR(2000),
  created_by        BIGINT REFERENCES users(user_id),
  updated_by        BIGINT REFERENCES users(user_id),
  created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT patient_reevaluations_pain_score_check CHECK (pain_score BETWEEN 0 AND 10)
);

-- ---------------------------------------------------------------------
-- 4. patient_follow_ups: follow-up visits and the next planned date.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_follow_ups (
  follow_up_id        BIGSERIAL PRIMARY KEY,
  patient_id          BIGINT NOT NULL REFERENCES patient_profiles(patient_id),
  follow_up_date      DATE NOT NULL,
  findings            VARCHAR(2000) NOT NULL,
  next_follow_up_date DATE,
  remarks             VARCHAR(2000),
  created_by          BIGINT REFERENCES users(user_id),
  updated_by          BIGINT REFERENCES users(user_id),
  created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT patient_follow_ups_next_date_check
    CHECK (next_follow_up_date IS NULL OR next_follow_up_date >= follow_up_date)
);

-- ---------------------------------------------------------------------
-- 5. patient_notes: append-only clinical notes (delete and re-add to edit).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_notes (
  note_id    BIGSERIAL PRIMARY KEY,
  patient_id BIGINT NOT NULL REFERENCES patient_profiles(patient_id),
  note_date  DATE NOT NULL,
  text       VARCHAR(2000) NOT NULL,
  created_by BIGINT REFERENCES users(user_id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 6. patient_documents: medical documents (photos, PDFs). blob_url is
--    never returned by the API: files are streamed through
--    GET /patients/:patientId/documents/:documentId/file.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_documents (
  document_id   BIGSERIAL PRIMARY KEY,
  patient_id    BIGINT NOT NULL REFERENCES patient_profiles(patient_id),
  name          VARCHAR(150) NOT NULL,
  blob_url      VARCHAR(1000) NOT NULL,
  blob_pathname VARCHAR(500) NOT NULL,
  content_type  VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  uploaded_by   BIGINT REFERENCES users(user_id),
  uploaded_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT patient_documents_size_bytes_check CHECK (size_bytes > 0)
);

-- ---------------------------------------------------------------------
-- 7. Indexes for the chart screen.
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_patient_reevaluations_patient ON patient_reevaluations (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_reevaluations_patient_date ON patient_reevaluations (patient_id, reevaluation_date);
CREATE INDEX IF NOT EXISTS idx_patient_follow_ups_patient ON patient_follow_ups (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_follow_ups_patient_date ON patient_follow_ups (patient_id, follow_up_date);
CREATE INDEX IF NOT EXISTS idx_patient_notes_patient ON patient_notes (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_documents_patient ON patient_documents (patient_id);
