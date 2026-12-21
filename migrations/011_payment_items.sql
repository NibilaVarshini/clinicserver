-- =====================================================================
-- 011: itemised reception bills.
--   1. medicines.price: catalogue price, used to fill in medicine lines
--      on a bill (still editable at the desk; NULL = no price set).
--   2. payments.appointment_id: the visit a bill was collected for.
--   3. payment_items: the lines of a bill (consultation, medicines, ...).
--      Bills made before this migration have no items and keep their
--      single fee / charge_type line.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. medicines.price
-- ---------------------------------------------------------------------
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS price NUMERIC(12,2);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'medicines'::regclass AND conname = 'medicines_price_check') THEN
    ALTER TABLE medicines ADD CONSTRAINT medicines_price_check CHECK (price IS NULL OR price >= 0);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 2. payments.appointment_id
-- ---------------------------------------------------------------------
ALTER TABLE payments ADD COLUMN IF NOT EXISTS appointment_id BIGINT REFERENCES appointments(appointment_id);
CREATE INDEX IF NOT EXISTS idx_payments_appointment ON payments (appointment_id);

-- ---------------------------------------------------------------------
-- 3. payment_items: one row per bill line. Names and prices are copied
--    so the bill reads the same after the catalogue changes. GST is
--    charged only on lines with gst_applicable (not on medicines).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_items (
  item_id        BIGSERIAL PRIMARY KEY,
  payment_id     BIGINT NOT NULL REFERENCES payments(payment_id),
  line_no        INTEGER NOT NULL,
  item_type      VARCHAR(20) NOT NULL,
  description    VARCHAR(200) NOT NULL,
  medicine_id    BIGINT REFERENCES medicines(medicine_id),
  quantity       NUMERIC(10,2) NOT NULL DEFAULT 1,
  unit_price     NUMERIC(12,2) NOT NULL,
  amount         NUMERIC(12,2) NOT NULL,
  gst_applicable BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT payment_items_type_check
    CHECK (item_type IN ('consultation', 'registration', 'treatment', 'medicine', 'other')),
  CONSTRAINT payment_items_quantity_check CHECK (quantity > 0),
  CONSTRAINT payment_items_unit_price_check CHECK (unit_price >= 0),
  CONSTRAINT payment_items_amount_check CHECK (amount >= 0),
  CONSTRAINT payment_items_payment_line_key UNIQUE (payment_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_payment_items_payment ON payment_items (payment_id);
