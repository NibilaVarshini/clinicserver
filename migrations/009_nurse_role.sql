-- =====================================================================
-- 009_nurse_role.sql
-- The Nurse role: nurse accounts (managed by Admin) and patient vitals
-- recorded against a checked-in appointment before the consultation starts.
-- Idempotent: safe to run more than once.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. The role
-- ---------------------------------------------------------------------
INSERT INTO roles (role_name, description)
VALUES ('Nurse', 'Records patient vitals after check-in')
ON CONFLICT (role_name) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. Nurse work details, mirroring receptionist_profiles
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS nurse_profiles (
  nurse_id    BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL UNIQUE REFERENCES users(user_id),
  shift       VARCHAR(100),
  joined_on   DATE,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- 3. Vitals can be recorded against an appointment before a consultation
--    exists; the consultation links the row when the doctor starts it.
-- ---------------------------------------------------------------------
ALTER TABLE patient_vitals
  ADD COLUMN IF NOT EXISTS appointment_id BIGINT REFERENCES appointments(appointment_id),
  ADD COLUMN IF NOT EXISTS recorded_by    BIGINT REFERENCES users(user_id);
ALTER TABLE patient_vitals ALTER COLUMN consultation_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_patient_vitals_appointment ON patient_vitals (appointment_id);

-- Backfill appointment_id for rows recorded with a consultation.
UPDATE patient_vitals v
   SET appointment_id = c.appointment_id
  FROM consultations c
 WHERE v.consultation_id = c.consultation_id
   AND v.appointment_id IS NULL;
