-- =====================================================================
-- 004_receptionist_profiles.sql
-- Work details for receptionists (shift, joining date), managed by Admin.
-- Idempotent: safe to run more than once.
-- =====================================================================

CREATE TABLE IF NOT EXISTS receptionist_profiles (
  receptionist_id BIGSERIAL PRIMARY KEY,
  user_id         BIGINT NOT NULL UNIQUE REFERENCES users(user_id),
  shift           VARCHAR(100),
  joined_on       DATE,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Backfill: every user who already holds the Receptionist role gets a
-- profile, with the account creation date as the joining date.
INSERT INTO receptionist_profiles (user_id, joined_on)
SELECT ur.user_id, u.created_at::date
  FROM user_roles ur
  JOIN roles r ON r.role_id = ur.role_id
  JOIN users u ON u.user_id = ur.user_id
 WHERE r.role_name = 'Receptionist'
ON CONFLICT (user_id) DO NOTHING;
