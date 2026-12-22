-- =====================================================================
-- 012: same-time bookings and the check-in queue.
--   1. Several patients may book the same doctor at the same time: the
--      clinic works as a queue, so appointments_no_overlap (002) goes.
--      A patient still cannot hold two overlapping appointments (checked
--      in the service).
--   2. appointments.queue_number: given when the patient is checked in,
--      counted per doctor per day (1, 2, 3 ...). NULL until check-in.
--   3. Existing checked-in / in-consultation / completed visits are
--      numbered in the order they were checked in.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Allow same-time bookings
-- ---------------------------------------------------------------------
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_no_overlap;

-- ---------------------------------------------------------------------
-- 2. queue_number
-- ---------------------------------------------------------------------
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS queue_number INT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'appointments'::regclass AND conname = 'appointments_queue_number_check') THEN
    ALTER TABLE appointments
      ADD CONSTRAINT appointments_queue_number_check CHECK (queue_number IS NULL OR queue_number > 0);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3. Backfill, before the unique index so the numbering is consistent
-- ---------------------------------------------------------------------
WITH checked_in AS (
  SELECT a.appointment_id,
         ROW_NUMBER() OVER (
           PARTITION BY a.doctor_id, a.appointment_date
           ORDER BY (SELECT MIN(h.changed_at) FROM appointment_status_history h
                      WHERE h.appointment_id = a.appointment_id AND h.new_status = 'Checked In') NULLS LAST,
                    a.start_time, a.appointment_id
         ) AS n
    FROM appointments a
   WHERE a.queue_number IS NULL
     AND a.status IN ('Checked In', 'In Consultation', 'Completed')
     AND NOT EXISTS (SELECT 1 FROM appointments q
                      WHERE q.doctor_id = a.doctor_id AND q.appointment_date = a.appointment_date
                        AND q.queue_number IS NOT NULL)
)
UPDATE appointments a
   SET queue_number = c.n
  FROM checked_in c
 WHERE a.appointment_id = c.appointment_id;

-- One number per doctor per day: the final guard against a duplicate.
CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_queue
  ON appointments (doctor_id, appointment_date, queue_number)
  WHERE queue_number IS NOT NULL;
