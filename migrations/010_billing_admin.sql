-- =====================================================================
-- 010_billing_admin.sql
-- Billing (payment requests, payments / bills, bill prints, refunds,
-- daily cash closing), clinic print settings, manual income, HR
-- employee records, treatment plans and the admin audit log.
-- Idempotent: safe to run more than once.
--
-- Some databases still have older clinic_settings, audit_logs and
-- treatment_plans tables (a key/value settings table, a column-diff audit
-- log, plans tied to a consultation). CREATE TABLE IF NOT EXISTS skips
-- those, so each is followed by a guarded upgrade that adds the columns
-- this schema needs. Nothing is dropped and no rows are changed.
--
-- The value lists in the CHECK constraints must match src/config/billing.js.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. clinic_settings: exactly one row (setting_id = 1). The print
--    template used on bills and printouts, and the billing defaults.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clinic_settings (
  setting_id       SMALLINT PRIMARY KEY DEFAULT 1,
  clinic_name      VARCHAR(150) NOT NULL,
  tagline          VARCHAR(200),
  address          VARCHAR(500),
  phone            VARCHAR(30),
  email            VARCHAR(150),
  registration     VARCHAR(100),
  gstin            VARCHAR(20),
  footer_note      VARCHAR(500),
  gst_rate         NUMERIC(5,4) NOT NULL DEFAULT 0.18,
  registration_fee NUMERIC(12,2) NOT NULL DEFAULT 300,
  updated_by       BIGINT REFERENCES users(user_id),
  updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT clinic_settings_single_row CHECK (setting_id = 1),
  CONSTRAINT clinic_settings_gst_rate_check CHECK (gst_rate >= 0 AND gst_rate <= 0.5),
  CONSTRAINT clinic_settings_registration_fee_check CHECK (registration_fee >= 0)
);

-- Upgrade an older key/value clinic_settings table (setting_key /
-- setting_value) to the single-row layout above.
ALTER TABLE clinic_settings
  ADD COLUMN IF NOT EXISTS clinic_name      VARCHAR(150),
  ADD COLUMN IF NOT EXISTS tagline          VARCHAR(200),
  ADD COLUMN IF NOT EXISTS address          VARCHAR(500),
  ADD COLUMN IF NOT EXISTS phone            VARCHAR(30),
  ADD COLUMN IF NOT EXISTS email            VARCHAR(150),
  ADD COLUMN IF NOT EXISTS registration     VARCHAR(100),
  ADD COLUMN IF NOT EXISTS gstin            VARCHAR(20),
  ADD COLUMN IF NOT EXISTS footer_note      VARCHAR(500),
  ADD COLUMN IF NOT EXISTS gst_rate         NUMERIC(5,4) NOT NULL DEFAULT 0.18,
  ADD COLUMN IF NOT EXISTS registration_fee NUMERIC(12,2) NOT NULL DEFAULT 300,
  ADD COLUMN IF NOT EXISTS updated_by       BIGINT REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'clinic_settings' AND column_name = 'setting_key') THEN
    ALTER TABLE clinic_settings ALTER COLUMN setting_key DROP NOT NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'clinic_settings'::regclass AND conname = 'clinic_settings_gst_rate_check') THEN
    ALTER TABLE clinic_settings
      ADD CONSTRAINT clinic_settings_gst_rate_check CHECK (gst_rate >= 0 AND gst_rate <= 0.5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'clinic_settings'::regclass AND conname = 'clinic_settings_registration_fee_check') THEN
    ALTER TABLE clinic_settings
      ADD CONSTRAINT clinic_settings_registration_fee_check CHECK (registration_fee >= 0);
  END IF;
END $$;

INSERT INTO clinic_settings (setting_id, clinic_name, tagline, address, phone, email, footer_note)
VALUES (1, 'PhysioCare Clinic', 'Move better. Heal faster.', '12, 4th Cross, Indiranagar, Bengaluru 560038',
        '+91 80 4567 8900', 'care@physiocare.in', 'This document is computer generated.')
ON CONFLICT (setting_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. patient_charges: an amount a patient owes (a treatment payment
--    request). Pending ones are the clinic's dues; collecting one at the
--    front desk creates its payment and marks it Paid.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS patient_charges (
  charge_id   BIGSERIAL PRIMARY KEY,
  patient_id  BIGINT NOT NULL REFERENCES patient_profiles(patient_id),
  doctor_id   BIGINT REFERENCES doctor_profiles(doctor_id),
  treatment   VARCHAR(200) NOT NULL,
  amount      NUMERIC(12,2) NOT NULL,
  status      VARCHAR(20) NOT NULL DEFAULT 'Pending',
  note        VARCHAR(1000),
  payment_id  BIGINT,
  created_by  BIGINT REFERENCES users(user_id),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  paid_at     TIMESTAMP,
  CONSTRAINT patient_charges_amount_check CHECK (amount > 0),
  CONSTRAINT patient_charges_status_check CHECK (status IN ('Pending', 'Paid', 'Cancelled'))
);
CREATE INDEX IF NOT EXISTS idx_patient_charges_patient ON patient_charges (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_charges_status ON patient_charges (status);

-- ---------------------------------------------------------------------
-- 3. payments: every amount collected, at the front desk (a GST bill)
--    or recorded by an admin. Patient and doctor names are copied so the
--    bill reads the same later; clinic_snapshot keeps the print header
--    as it was when the bill was made.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  payment_id      BIGSERIAL PRIMARY KEY,
  bill_no         VARCHAR(30) NOT NULL UNIQUE,
  patient_id      BIGINT REFERENCES patient_profiles(patient_id),
  patient_name    VARCHAR(150) NOT NULL,
  patient_code    VARCHAR(50),
  patient_phone   VARCHAR(30),
  patient_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  doctor_id       BIGINT REFERENCES doctor_profiles(doctor_id),
  doctor_name     VARCHAR(150),
  visit_type      VARCHAR(20) NOT NULL DEFAULT 'other',
  charge_type     VARCHAR(100),
  fee             NUMERIC(12,2) NOT NULL DEFAULT 0,
  gst_rate        NUMERIC(5,4) NOT NULL DEFAULT 0,
  cgst            NUMERIC(12,2) NOT NULL DEFAULT 0,
  sgst            NUMERIC(12,2) NOT NULL DEFAULT 0,
  gst             NUMERIC(12,2) NOT NULL DEFAULT 0,
  total           NUMERIC(12,2) NOT NULL,
  mode            VARCHAR(10) NOT NULL,
  reference       VARCHAR(100),
  upi_mobile      VARCHAR(20),
  note            VARCHAR(1000),
  charge_id       BIGINT UNIQUE REFERENCES patient_charges(charge_id),
  source          VARCHAR(20) NOT NULL DEFAULT 'reception',
  clinic_snapshot JSONB,
  collected_on    DATE NOT NULL,
  collected_by    BIGINT REFERENCES users(user_id),
  collected_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT payments_total_check CHECK (total > 0),
  CONSTRAINT payments_fee_check CHECK (fee >= 0),
  CONSTRAINT payments_mode_check CHECK (mode IN ('UPI', 'Cash')),
  CONSTRAINT payments_visit_type_check CHECK (visit_type IN ('new', 'old', 'treatment', 'other')),
  CONSTRAINT payments_source_check CHECK (source IN ('reception', 'admin'))
);
CREATE INDEX IF NOT EXISTS idx_payments_collected_on ON payments (collected_on);
CREATE INDEX IF NOT EXISTS idx_payments_patient ON payments (patient_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'patient_charges_payment_fk') THEN
    ALTER TABLE patient_charges
      ADD CONSTRAINT patient_charges_payment_fk FOREIGN KEY (payment_id) REFERENCES payments(payment_id);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 4. refunds: money returned. Linked to a payment when there is one;
--    the service keeps the refunded total within the payment's total.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS refunds (
  refund_id    BIGSERIAL PRIMARY KEY,
  payment_id   BIGINT REFERENCES payments(payment_id),
  patient_name VARCHAR(150) NOT NULL,
  amount       NUMERIC(12,2) NOT NULL,
  mode         VARCHAR(10) NOT NULL DEFAULT 'Cash',
  reason       VARCHAR(500) NOT NULL,
  refund_date  DATE NOT NULL,
  recorded_by  BIGINT REFERENCES users(user_id),
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT refunds_amount_check CHECK (amount > 0),
  CONSTRAINT refunds_mode_check CHECK (mode IN ('UPI', 'Cash'))
);
CREATE INDEX IF NOT EXISTS idx_refunds_payment ON refunds (payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_date ON refunds (refund_date);

-- ---------------------------------------------------------------------
-- 5. cash_closings: one closed day each. Opening cash carries over from
--    the previous closing's counted cash.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_closings (
  closing_id     BIGSERIAL PRIMARY KEY,
  closing_date   DATE NOT NULL UNIQUE,
  opening_cash   NUMERIC(12,2) NOT NULL DEFAULT 0,
  cash_collected NUMERIC(12,2) NOT NULL DEFAULT 0,
  cash_refunded  NUMERIC(12,2) NOT NULL DEFAULT 0,
  upi_total      NUMERIC(12,2) NOT NULL DEFAULT 0,
  expected_cash  NUMERIC(12,2) NOT NULL DEFAULT 0,
  counted_cash   NUMERIC(12,2) NOT NULL,
  notes          VARCHAR(1000),
  closed_by      BIGINT REFERENCES users(user_id),
  closed_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT cash_closings_counted_cash_check CHECK (counted_cash >= 0)
);

-- ---------------------------------------------------------------------
-- 6. print_jobs: every document printed. Bill copies carry payment_id
--    and their copy number (copy 2 onwards is a reprint).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS print_jobs (
  print_job_id  BIGSERIAL PRIMARY KEY,
  document_type VARCHAR(40) NOT NULL,
  entity_label  VARCHAR(200),
  payment_id    BIGINT REFERENCES payments(payment_id),
  copy_no       INTEGER NOT NULL DEFAULT 1,
  reprint       BOOLEAN NOT NULL DEFAULT FALSE,
  printed_by    BIGINT REFERENCES users(user_id),
  printed_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT print_jobs_document_type_check
    CHECK (document_type IN ('prescription', 'treatment_plan', 'discharge_summary', 'invoice', 'payslip'))
);
CREATE INDEX IF NOT EXISTS idx_print_jobs_payment ON print_jobs (payment_id);

-- ---------------------------------------------------------------------
-- 7. employees: HR records for clinic staff (with or without a login).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employees (
  employee_id   BIGSERIAL PRIMARY KEY,
  full_name     VARCHAR(150) NOT NULL,
  date_of_birth DATE,
  gender        VARCHAR(10),
  contact       VARCHAR(20),
  category      VARCHAR(20) NOT NULL DEFAULT 'Employee',
  role_label    VARCHAR(100),
  salary        NUMERIC(12,2),
  stipend       NUMERIC(12,2),
  shift         VARCHAR(50),
  joined_on     DATE,
  status        VARCHAR(20) NOT NULL DEFAULT 'Active',
  created_by    BIGINT REFERENCES users(user_id),
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT employees_category_check CHECK (category IN ('Employee', 'Intern', 'Temp')),
  CONSTRAINT employees_status_check CHECK (status IN ('Active', 'Inactive')),
  CONSTRAINT employees_salary_check CHECK (salary IS NULL OR salary >= 0),
  CONSTRAINT employees_stipend_check CHECK (stipend IS NULL OR stipend >= 0)
);

-- ---------------------------------------------------------------------
-- 8. other_income: income that is not a patient payment, entered by an
--    admin for the income report.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS other_income (
  income_id   BIGSERIAL PRIMARY KEY,
  label       VARCHAR(150) NOT NULL,
  amount      NUMERIC(12,2) NOT NULL,
  income_date DATE NOT NULL,
  created_by  BIGINT REFERENCES users(user_id),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT other_income_amount_check CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_other_income_date ON other_income (income_date);

-- ---------------------------------------------------------------------
-- 9. audit_logs: who did or viewed what (payments, refunds, cash
--    closing, patient records opened by an admin, settings, …).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  log_id      BIGSERIAL PRIMARY KEY,
  log_type    VARCHAR(30) NOT NULL,
  label       VARCHAR(300) NOT NULL,
  entity_type VARCHAR(40),
  entity_id   BIGINT,
  user_id     BIGINT REFERENCES users(user_id),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade an older audit_logs table (action / table_name / record_id /
-- old_values / new_values). Its columns are kept; action becomes optional.
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS log_type    VARCHAR(30),
  ADD COLUMN IF NOT EXISTS label       VARCHAR(300),
  ADD COLUMN IF NOT EXISTS entity_type VARCHAR(40),
  ADD COLUMN IF NOT EXISTS entity_id   BIGINT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'audit_logs' AND column_name = 'action') THEN
    ALTER TABLE audit_logs ALTER COLUMN action DROP NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);

-- ---------------------------------------------------------------------
-- 10. treatment_plans: a course of physiotherapy sessions with its
--     exercises and a log of sessions done.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS treatment_plans (
  plan_id            BIGSERIAL PRIMARY KEY,
  patient_id         BIGINT NOT NULL REFERENCES patient_profiles(patient_id),
  doctor_id          BIGINT REFERENCES doctor_profiles(doctor_id),
  title              VARCHAR(150) NOT NULL,
  start_date         DATE NOT NULL,
  total_sessions     INTEGER NOT NULL,
  completed_sessions INTEGER NOT NULL DEFAULT 0,
  frequency          VARCHAR(100),
  status             VARCHAR(20) NOT NULL DEFAULT 'active',
  exercises          JSONB NOT NULL DEFAULT '[]'::jsonb,
  progress           JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes              VARCHAR(1000),
  created_by         BIGINT REFERENCES users(user_id),
  created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT treatment_plans_sessions_check CHECK (total_sessions BETWEEN 1 AND 500),
  CONSTRAINT treatment_plans_completed_check CHECK (completed_sessions BETWEEN 0 AND total_sessions),
  CONSTRAINT treatment_plans_status_check CHECK (status IN ('active', 'completed', 'cancelled'))
);

-- Upgrade an older treatment_plans table (treatment_plan_id, plan_name,
-- consultation_id required, capitalised statuses). treatment_plan_exercises
-- and treatment_sessions reference it; renaming the key keeps those links.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'treatment_plans' AND column_name = 'treatment_plan_id')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'treatment_plans' AND column_name = 'plan_id') THEN
    ALTER TABLE treatment_plans RENAME COLUMN treatment_plan_id TO plan_id;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'treatment_plans' AND column_name = 'plan_name')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'treatment_plans' AND column_name = 'title') THEN
    ALTER TABLE treatment_plans RENAME COLUMN plan_name TO title;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'treatment_plans' AND column_name = 'consultation_id') THEN
    ALTER TABLE treatment_plans ALTER COLUMN consultation_id DROP NOT NULL;
  END IF;
  ALTER TABLE treatment_plans ALTER COLUMN doctor_id DROP NOT NULL;
END $$;

ALTER TABLE treatment_plans
  ADD COLUMN IF NOT EXISTS completed_sessions INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS frequency          VARCHAR(100),
  ADD COLUMN IF NOT EXISTS exercises          JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS progress           JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes              VARCHAR(1000),
  ADD COLUMN IF NOT EXISTS created_by         BIGINT REFERENCES users(user_id),
  ADD COLUMN IF NOT EXISTS updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE treatment_plans ALTER COLUMN status SET DEFAULT 'active';

DO $$
BEGIN
  -- The older status check allows 'Active', 'Completed', 'On Hold', 'Cancelled'.
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'treatment_plans'::regclass AND conname = 'treatment_plans_status_check'
                AND pg_get_constraintdef(oid) LIKE '%Active%') THEN
    ALTER TABLE treatment_plans DROP CONSTRAINT treatment_plans_status_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'treatment_plans'::regclass AND conname = 'treatment_plans_status_check') THEN
    ALTER TABLE treatment_plans
      ADD CONSTRAINT treatment_plans_status_check CHECK (status IN ('active', 'completed', 'cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'treatment_plans'::regclass AND conname = 'treatment_plans_sessions_check') THEN
    ALTER TABLE treatment_plans
      ADD CONSTRAINT treatment_plans_sessions_check CHECK (total_sessions BETWEEN 1 AND 500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'treatment_plans'::regclass AND conname = 'treatment_plans_completed_check') THEN
    ALTER TABLE treatment_plans
      ADD CONSTRAINT treatment_plans_completed_check CHECK (completed_sessions BETWEEN 0 AND total_sessions);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_treatment_plans_patient ON treatment_plans (patient_id);
CREATE INDEX IF NOT EXISTS idx_treatment_plans_doctor ON treatment_plans (doctor_id);
