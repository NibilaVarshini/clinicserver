-- =====================================================================
-- 005_assets_expenses.sql
-- Clinic assets (inventory, maintenance schedule, repair log) and
-- expenses, managed by Admin.
-- Idempotent: safe to run more than once.
--
-- The value lists in the CHECK constraints must match
-- src/config/asset-expense.js.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. assets: never deleted, only set to 'Retired', so their repairs and
--    linked expenses stay intact.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assets (
  asset_id                  BIGSERIAL PRIMARY KEY,
  name                      VARCHAR(150) NOT NULL,
  category                  VARCHAR(50) NOT NULL,
  quantity                  INTEGER NOT NULL DEFAULT 1,
  location                  VARCHAR(150),
  purchase_date             DATE,
  cost                      NUMERIC(12,2) NOT NULL DEFAULT 0,
  status                    VARCHAR(30) NOT NULL DEFAULT 'Active',
  warranty_until            DATE,
  maintenance_interval_days INTEGER NOT NULL DEFAULT 90,
  next_maintenance_date     DATE,
  linked_equipment_id       VARCHAR(100),
  notes                     VARCHAR(1000),
  created_by                BIGINT REFERENCES users(user_id),
  created_at                TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at                TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT assets_category_check
    CHECK (category IN ('Fans', 'Beds', 'AC', 'Inverter', 'Tables', 'Chairs', 'Machines')),
  CONSTRAINT assets_status_check
    CHECK (status IN ('Active', 'Needs repair', 'Under maintenance', 'Retired')),
  CONSTRAINT assets_quantity_check CHECK (quantity BETWEEN 1 AND 10000),
  CONSTRAINT assets_cost_check CHECK (cost >= 0),
  CONSTRAINT assets_maintenance_interval_days_check CHECK (maintenance_interval_days BETWEEN 1 AND 3650)
);

-- ---------------------------------------------------------------------
-- 2. expenses: what the clinic spends. Created before asset_repairs,
--    which references it.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  expense_id   BIGSERIAL PRIMARY KEY,
  title        VARCHAR(150) NOT NULL,
  category     VARCHAR(50) NOT NULL,
  amount       NUMERIC(12,2) NOT NULL,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  expense_date DATE NOT NULL,
  payment_mode VARCHAR(10) NOT NULL DEFAULT 'UPI',
  asset_id     BIGINT REFERENCES assets(asset_id),
  has_bill     BOOLEAN NOT NULL DEFAULT FALSE,
  note         VARCHAR(1000),
  created_by   BIGINT REFERENCES users(user_id),
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT expenses_category_check
    CHECK (category IN ('Electricity', 'Maintenance', 'Food', 'Stationery', 'Purchases', 'Infrastructure', 'Equipment')),
  CONSTRAINT expenses_payment_mode_check CHECK (payment_mode IN ('UPI', 'Cash')),
  CONSTRAINT expenses_amount_check CHECK (amount > 0)
);

-- ---------------------------------------------------------------------
-- 3. asset_repairs: repair log. expense_id is the automatically created
--    expense; NULL for a zero-cost repair (e.g. under warranty).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS asset_repairs (
  repair_id   BIGSERIAL PRIMARY KEY,
  asset_id    BIGINT NOT NULL REFERENCES assets(asset_id),
  repair_date DATE NOT NULL,
  cost        NUMERIC(12,2) NOT NULL,
  vendor      VARCHAR(150),
  note        VARCHAR(1000),
  expense_id  BIGINT UNIQUE REFERENCES expenses(expense_id),
  created_by  BIGINT REFERENCES users(user_id),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT asset_repairs_cost_check CHECK (cost >= 0)
);

-- ---------------------------------------------------------------------
-- 4. Indexes for filters, statistics and look-ups.
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_expenses_expense_date ON expenses (expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_asset ON expenses (asset_id);
CREATE INDEX IF NOT EXISTS idx_asset_repairs_asset ON asset_repairs (asset_id);
CREATE INDEX IF NOT EXISTS idx_assets_next_maintenance_date ON assets (next_maintenance_date);
CREATE INDEX IF NOT EXISTS idx_assets_status ON assets (status);
