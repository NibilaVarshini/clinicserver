-- =====================================================================
-- 002_appointments.sql
-- Objects required by the patient / doctor-schedule / appointment module.
-- Idempotent: safe to run more than once. Existing tables (appointments,
-- appointment_status_history, doctor_availability, clinic_holidays,
-- patient_profiles, doctor_profiles) are only ALTERed, never recreated.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. btree_gist lets an exclusion constraint combine "doctor_id =" with
--    "time range overlaps". Supabase keeps extensions in "extensions".
-- ---------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- ---------------------------------------------------------------------
-- 2. appointments: cancellation details (updated_at already exists).
-- ---------------------------------------------------------------------
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by BIGINT REFERENCES users(user_id);

-- ---------------------------------------------------------------------
-- 3. Double-booking guard. A doctor can never hold two overlapping
--    active appointments, however many requests race each other.
--    Cancelled rows are excluded, so cancelling releases the slot.
--    '[)' means 09:00-09:30 and 09:30-10:00 do not overlap.
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'appointments_no_overlap'
       AND conrelid = 'appointments'::regclass
  ) THEN
    ALTER TABLE appointments
      ADD CONSTRAINT appointments_no_overlap
      EXCLUDE USING gist (
        doctor_id WITH =,
        tsrange(appointment_date + start_time, appointment_date + end_time, '[)') WITH &&
      )
      WHERE (status NOT IN ('Cancelled', 'Rescheduled'));
  END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 4. Reschedule audit trail (the appointment keeps its ID).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS appointment_reschedule_history (
  id                   BIGSERIAL PRIMARY KEY,
  appointment_id       BIGINT NOT NULL REFERENCES appointments(appointment_id),
  old_appointment_date DATE NOT NULL,
  old_start_time       TIME NOT NULL,
  old_end_time         TIME NOT NULL,
  new_appointment_date DATE NOT NULL,
  new_start_time       TIME NOT NULL,
  new_end_time         TIME NOT NULL,
  reason               TEXT,
  changed_by           BIGINT REFERENCES users(user_id),
  created_at           TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 5. Indexes. appointments already has indexes on patient_id, doctor_id,
--    appointment_date, status and (doctor_id, appointment_date).
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_appointment_status_history_appointment
  ON appointment_status_history (appointment_id);

CREATE INDEX IF NOT EXISTS idx_appointment_reschedule_history_appointment
  ON appointment_reschedule_history (appointment_id);

CREATE INDEX IF NOT EXISTS idx_doctor_availability_doctor_day
  ON doctor_availability (doctor_id, day_of_week);

CREATE INDEX IF NOT EXISTS idx_appointments_patient_date_active
  ON appointments (patient_id, appointment_date)
  WHERE status <> 'Cancelled';
