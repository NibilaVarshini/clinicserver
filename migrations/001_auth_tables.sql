-- =====================================================================
-- 001_auth_tables.sql
-- Additional objects required by the authentication module.
-- Idempotent: safe to run more than once. Does NOT recreate any of the
-- existing tables (roles, users, user_roles, doctor_profiles,
-- patient_profiles).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ensure the four application roles exist (no-op if already seeded)
-- ---------------------------------------------------------------------
INSERT INTO roles (role_name, description) VALUES
  ('Admin', 'Complete application access'),
  ('Doctor', 'Patient consultation and treatment management'),
  ('Receptionist', 'Patient registration and appointment management'),
  ('Patient', 'Personal appointments and medical records')
ON CONFLICT (role_name) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. users: flag accounts that were given a temporary password by an
--    admin (doctors / receptionists) so the app can force a change.
-- ---------------------------------------------------------------------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- Case-insensitive email lookups used by login / forgot-password.
CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users (LOWER(email));

-- ---------------------------------------------------------------------
-- 3. refresh_tokens: only SHA-256 hashes of refresh tokens are stored.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS refresh_tokens (
  refresh_token_id BIGSERIAL PRIMARY KEY,
  user_id          BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  jti              UUID NOT NULL UNIQUE,
  token_hash       TEXT NOT NULL UNIQUE,
  expires_at       TIMESTAMP NOT NULL,
  revoked_at       TIMESTAMP,
  replaced_by      BIGINT REFERENCES refresh_tokens(refresh_token_id) ON DELETE SET NULL,
  user_agent       TEXT,
  ip_address       VARCHAR(64),
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_active
  ON refresh_tokens (user_id) WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------------
-- 4. password_reset_otps: hashed OTPs and the short-lived reset token
--    issued after a successful OTP verification.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_otps (
  otp_id                 BIGSERIAL PRIMARY KEY,
  user_id                BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  otp_hash               TEXT NOT NULL,
  expires_at             TIMESTAMP NOT NULL,
  attempts               INTEGER NOT NULL DEFAULT 0,
  verified_at            TIMESTAMP,
  reset_token_hash       TEXT UNIQUE,
  reset_token_expires_at TIMESTAMP,
  used_at                TIMESTAMP,
  created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user_id
  ON password_reset_otps (user_id) WHERE used_at IS NULL;

-- ---------------------------------------------------------------------
-- 5. Sequence backing human-readable patient codes (PT-2026-000001).
-- ---------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS patient_code_seq START WITH 1 INCREMENT BY 1;
