-- =====================================================================
-- 013: link a payment request to its visit.
--   patient_charges.appointment_id: the appointment a registration or
--   visit fee was raised for, so the front desk can bill the medicines
--   the doctor prescribed at that visit. NULL for requests raised
--   outside a booking (doctor treatment charges, dues).
-- =====================================================================

ALTER TABLE patient_charges
  ADD COLUMN IF NOT EXISTS appointment_id BIGINT REFERENCES appointments(appointment_id);

CREATE INDEX IF NOT EXISTS idx_patient_charges_appointment ON patient_charges (appointment_id);
