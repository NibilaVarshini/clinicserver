'use strict';

const db = require('../config/db');
const env = require('../config/env');
const AppError = require('../utils/app-error');
const { resolveActiveRole } = require('../config/roles');
const { hashPassword, comparePassword, compareWithDummy } = require('../utils/password.util');
const { verifyRefreshToken, TokenExpiredError } = require('../utils/jwt.util');
const { sha256, safeEqualHex, generateOtp, generateRandomToken } = require('../utils/crypto.util');
const userService = require('./user.service');
const patientService = require('./patient.service');
const tokenService = require('./token.service');
const mailService = require('./mail.service');
const doctorService = require('./doctor.service');
const blobService = require('./blob.service');
const { ROLES } = require('../config/roles');
const { IMAGE_TYPES, detectFileType } = require('../utils/file-type.util');
const { OWN_DOCTOR_FIELDS } = require('../validators/auth.validator');

const INVALID_CREDENTIALS = 'Invalid email or password';
const INVALID_OTP = 'Invalid or expired OTP';
const FORGOT_PASSWORD_MESSAGE =
  'If an account exists for this email, a password reset code has been sent.';

/** OTPs are HMAC'd with a server-side pepper so a DB leak alone can't brute-force them. */
const otpPepper = sha256(`otp-pepper:${env.jwt.refreshSecret}`);
const hashOtp = (otpId, otp) => sha256(`${otpPepper}:${otpId}:${otp}`);

/**
 * profileIds ({ patient_id, doctor_id, receptionist_id, nurse_id }) lets clients scope
 * their calls (e.g. GET /patients/:patientId) without guessing from user_id.
 */
function buildAuthPayload(user, activeRole, tokens, profileIds = {}) {
  return {
    user: {
      user_id: user.user_id,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      profile_image: user.profile_image,
      roles: user.roles,
      active_role: activeRole,
      must_change_password: user.must_change_password,
      patient_id: profileIds.patient_id ?? null,
      doctor_id: profileIds.doctor_id ?? null,
      receptionist_id: profileIds.receptionist_id ?? null,
      nurse_id: profileIds.nurse_id ?? null,
    },
    ...tokens,
  };
}

// ---------------------------------------------------------------------------
// Patient registration
// ---------------------------------------------------------------------------

async function registerPatient(data) {
  const passwordHash = await hashPassword(data.password);
  // Role is always Patient – never taken from the request.
  return db.withTransaction((client) => patientService.createPatientRecord(client, data, { passwordHash }));
}

// ---------------------------------------------------------------------------
// Login / tokens
// ---------------------------------------------------------------------------

async function login({ email, password, active_role }, meta) {
  const user = await userService.findByEmailWithHash(email);

  if (!user) {
    await compareWithDummy(password);
    throw AppError.unauthorized(INVALID_CREDENTIALS);
  }

  const passwordOk = await comparePassword(password, user.password_hash);
  if (!passwordOk) throw AppError.unauthorized(INVALID_CREDENTIALS);

  if (!user.is_active) throw AppError.forbidden('Your account has been deactivated. Please contact the clinic.');

  if (!user.roles.length) throw AppError.forbidden('No role is assigned to this account. Please contact the clinic.');

  const activeRole = resolveActiveRole(user.roles, active_role);
  if (!activeRole) throw AppError.forbidden(`You are not assigned the "${active_role}" role`);

  const [{ tokens }, profileIds] = await Promise.all([
    tokenService.issueTokens(user, activeRole, meta),
    userService.getProfileIds(user.user_id),
  ]);
  return buildAuthPayload(userService.toPublicUser(user), activeRole, tokens, profileIds);
}

/**
 * Refresh-token rotation with reuse detection:
 *  - a valid, unrevoked token is revoked and replaced by a new pair;
 *  - presenting a token that was already rotated means it was stolen or
 *    replayed, so every session of that user is revoked.
 */
async function refreshTokens(rawRefreshToken, meta) {
  let payload;
  try {
    payload = verifyRefreshToken(rawRefreshToken);
  } catch (err) {
    throw AppError.unauthorized(err instanceof TokenExpiredError ? 'Refresh token expired' : 'Invalid refresh token');
  }

  const outcome = await db.withTransaction(async (client) => {
    const stored = await tokenService.findByRawTokenForUpdate(rawRefreshToken, client);

    if (!stored || Number(stored.user_id) !== Number(payload.user_id)) {
      return { error: AppError.unauthorized('Invalid refresh token') };
    }
    if (stored.revoked_at) {
      return stored.replaced_by
        ? { reuseDetected: true, userId: stored.user_id }
        : { error: AppError.unauthorized('Refresh token has been revoked') };
    }
    if (stored.is_expired) {
      return { error: AppError.unauthorized('Refresh token expired') };
    }

    const user = await userService.findById(stored.user_id, client);
    if (!user) {
      await tokenService.revokeById(stored.refresh_token_id, client);
      return { error: AppError.unauthorized('User no longer exists') };
    }
    if (!user.is_active) {
      await tokenService.revokeAllForUser(user.user_id, client);
      return { error: AppError.forbidden('Your account has been deactivated. Please contact the clinic.') };
    }

    const activeRole = resolveActiveRole(user.roles, payload.active_role) || resolveActiveRole(user.roles);
    if (!activeRole) {
      return { error: AppError.forbidden('No role is assigned to this account. Please contact the clinic.') };
    }

    const { tokens, refreshTokenId } = await tokenService.issueTokens(user, activeRole, meta, client);
    await tokenService.markRotated(stored.refresh_token_id, refreshTokenId, client);
    const profileIds = await userService.getProfileIds(user.user_id, client);

    return { result: buildAuthPayload(user, activeRole, tokens, profileIds) };
  });

  if (outcome.reuseDetected) {
    // Committed outside the rotation transaction so it is never rolled back.
    await tokenService.revokeAllForUser(outcome.userId);
    throw AppError.unauthorized('Refresh token reuse detected. All sessions have been signed out; please log in again.');
  }
  if (outcome.error) throw outcome.error;
  return outcome.result;
}

async function logout(userId, { refresh_token, all_devices }) {
  if (all_devices) {
    await tokenService.revokeAllForUser(userId);
    return;
  }
  // Idempotent: unknown/already-revoked tokens or tokens of other users are a no-op.
  await tokenService.revokeRawTokenForUser(refresh_token, userId);
}

async function getMe(userId, activeRole) {
  const user = await userService.findById(userId);
  if (!user) throw AppError.notFound('User not found');
  const profiles = await userService.getProfiles(userId, user.roles);
  return {
    ...user,
    active_role: resolveActiveRole(user.roles, activeRole) || resolveActiveRole(user.roles),
    account_status: user.is_active ? 'active' : 'inactive',
    profiles,
  };
}

// ---------------------------------------------------------------------------
// Own profile
// ---------------------------------------------------------------------------

/** "col = $n" pairs for the fields present in `body`, numbered from $1. */
function setClause(fields, body) {
  const present = fields.filter((f) => body[f] !== undefined);
  return { sets: present.map((f, i) => `${f} = $${i + 1}`), values: present.map((f) => body[f]) };
}

/**
 * PUT /auth/me: name and phone for everyone; with the Doctor active role also
 * the professional details. One transaction. Tokens are not reissued: the API
 * never reads these fields from the access token.
 */
async function updateMe(userId, activeRole, body) {
  const doctorFields = OWN_DOCTOR_FIELDS.filter((f) => body[f] !== undefined);
  if (doctorFields.length && activeRole !== ROLES.DOCTOR) {
    throw AppError.validation(
      doctorFields.map((field) => ({ field, message: 'Only doctors can set this field', location: 'body' }))
    );
  }

  await db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT user_id, phone FROM users WHERE user_id = $1 FOR UPDATE', [userId]);
    if (!rows[0]) throw AppError.notFound('User not found');
    if (body.phone && body.phone !== rows[0].phone) {
      await userService.assertUniqueContact(client, { phone: body.phone }, userId);
    }

    if (doctorFields.length) {
      const { rows: doctorRows } = await client.query(
        'SELECT doctor_id, registration_number FROM doctor_profiles WHERE user_id = $1 FOR UPDATE',
        [userId]
      );
      const doctor = doctorRows[0];
      if (!doctor) throw AppError.forbidden('No doctor profile is linked to this account. Please contact the clinic.');
      if (
        body.registration_number &&
        body.registration_number.toLowerCase() !== (doctor.registration_number || '').toLowerCase()
      ) {
        await doctorService.assertUniqueRegistrationNumber(client, body.registration_number, doctor.doctor_id);
      }
      const profile = setClause(doctorFields, body);
      await client.query(
        `UPDATE doctor_profiles SET ${profile.sets.join(', ')} WHERE doctor_id = $${profile.values.length + 1}`,
        [...profile.values, doctor.doctor_id]
      );
    }

    const user = setClause(['full_name', 'phone'], body);
    await client.query(
      `UPDATE users SET ${[...user.sets, 'updated_at = NOW()'].join(', ')} WHERE user_id = $${user.values.length + 1}`,
      [...user.values, userId]
    );
  });

  return getMe(userId, activeRole);
}

/** Sets users.profile_image and returns the previous value. */
async function replaceProfileImage(userId, url) {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT profile_image FROM users WHERE user_id = $1 FOR UPDATE', [userId]);
    if (!rows[0]) throw AppError.notFound('User not found');
    await client.query('UPDATE users SET profile_image = $1, updated_at = NOW() WHERE user_id = $2', [url, userId]);
    return rows[0].profile_image;
  });
}

/** Deletes a previous photo only when it is on our Blob store; external URLs are left alone. */
async function discardOldPhoto(previousUrl, currentUrl) {
  if (previousUrl && previousUrl !== currentUrl && blobService.isOwnBlobUrl(previousUrl)) {
    await blobService.remove(previousUrl);
  }
}

/**
 * POST /auth/me/photo: uploads a JPEG / PNG / WebP (checked by its bytes) as
 * a public blob, stores its URL, and only after that commit deletes the
 * previous photo.
 */
async function setMyPhoto(userId, file) {
  const contentType = detectFileType(file.buffer, IMAGE_TYPES);
  if (!contentType) {
    throw AppError.validation(
      [{ field: 'file', message: 'Only JPEG, PNG and WebP images are accepted', location: 'body' }],
      'Unsupported file type'
    );
  }

  const blob = await blobService.upload(`users/${userId}/avatar`, file.buffer, contentType, blobService.ACCESS.AVATAR);
  let previous;
  try {
    previous = await replaceProfileImage(userId, blob.url);
  } catch (err) {
    await blobService.remove(blob.url);
    throw err;
  }
  await discardOldPhoto(previous, blob.url);
  return { profile_image: blob.url };
}

/** DELETE /auth/me/photo: clears profile_image, then deletes the blob if it was ours. */
async function clearMyPhoto(userId) {
  const previous = await replaceProfileImage(userId, null);
  await discardOldPhoto(previous, null);
  return { profile_image: null };
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

async function updatePasswordAndRevokeSessions(client, userId, newPassword) {
  const passwordHash = await hashPassword(newPassword);
  await client.query(
    `UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW()
      WHERE user_id = $2`,
    [passwordHash, userId]
  );
  await tokenService.revokeAllForUser(userId, client);
}

async function changePassword(userId, { current_password, new_password }) {
  const user = await userService.findByIdWithHash(userId);
  if (!user) throw AppError.notFound('User not found');

  const ok = await comparePassword(current_password, user.password_hash);
  if (!ok) {
    throw AppError.badRequest('Current password is incorrect', [
      { field: 'current_password', message: 'Current password is incorrect' },
    ]);
  }
  if (await comparePassword(new_password, user.password_hash)) {
    throw AppError.validation([{ field: 'new_password', message: 'New password must be different from the current password' }]);
  }

  await db.withTransaction(async (client) => {
    await updatePasswordAndRevokeSessions(client, userId, new_password);
    // Any pending reset codes become useless once the password changes.
    await client.query('UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [userId]);
  });
}

async function forgotPassword(email) {
  const user = await userService.findByEmailWithHash(email);

  if (user && user.is_active) {
    const otp = generateOtp();
    await db.withTransaction(async (client) => {
      // Only the newest code is valid.
      await client.query(
        'UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [user.user_id]
      );
      const { rows } = await client.query(
        `INSERT INTO password_reset_otps (user_id, otp_hash, expires_at)
         VALUES ($1, 'pending', NOW() + make_interval(mins => $2))
         RETURNING otp_id`,
        [user.user_id, env.otp.expiresMinutes]
      );
      await client.query('UPDATE password_reset_otps SET otp_hash = $1 WHERE otp_id = $2', [
        hashOtp(rows[0].otp_id, otp),
        rows[0].otp_id,
      ]);
    });
    mailService.sendPasswordResetOtp({ to: user.email, fullName: user.full_name, otp });
  }

  // Identical response whether or not the email exists.
  return { message: FORGOT_PASSWORD_MESSAGE };
}

/**
 * Checks `otp` against the user's latest pending code, counting failed
 * attempts. Returns { row } or { error }; never throws for a wrong code so
 * the attempt counter update is committed by the caller's transaction.
 */
async function checkOtp(client, email, otp) {
  const { rows } = await client.query(
    `SELECT p.otp_id, p.user_id, p.otp_hash, p.attempts, (p.expires_at <= NOW()) AS is_expired
       FROM password_reset_otps p
       JOIN users u ON u.user_id = p.user_id
      WHERE LOWER(u.email) = LOWER($1) AND u.is_active = TRUE
        AND p.used_at IS NULL AND p.verified_at IS NULL
      ORDER BY p.created_at DESC, p.otp_id DESC
      LIMIT 1
      FOR UPDATE OF p`,
    [email]
  );
  const row = rows[0];

  if (!row || row.is_expired) return { error: AppError.badRequest(INVALID_OTP) };

  if (row.attempts >= env.otp.maxAttempts) {
    return { error: AppError.badRequest('Too many incorrect attempts. Please request a new code.') };
  }

  if (!safeEqualHex(hashOtp(row.otp_id, otp), row.otp_hash)) {
    await client.query('UPDATE password_reset_otps SET attempts = attempts + 1 WHERE otp_id = $1', [row.otp_id]);
    return { error: AppError.badRequest(INVALID_OTP) };
  }

  return { row };
}

async function verifyOtp({ email, otp }) {
  const outcome = await db.withTransaction(async (client) => {
    const { row, error } = await checkOtp(client, email, otp);
    if (error) return { error };

    const resetToken = generateRandomToken(32);
    await client.query(
      `UPDATE password_reset_otps
          SET verified_at = NOW(),
              reset_token_hash = $1,
              reset_token_expires_at = NOW() + make_interval(mins => $2)
        WHERE otp_id = $3`,
      [sha256(resetToken), env.otp.resetTokenExpiresMinutes, row.otp_id]
    );
    return {
      result: { reset_token: resetToken, expires_in: env.otp.resetTokenExpiresMinutes * 60 },
    };
  });

  if (outcome.error) throw outcome.error;
  return outcome.result;
}

async function resetPassword({ reset_token, email, otp, new_password }) {
  const outcome = await db.withTransaction(async (client) => {
    let otpRow;

    if (reset_token) {
      const { rows } = await client.query(
        `SELECT p.otp_id, p.user_id
           FROM password_reset_otps p
           JOIN users u ON u.user_id = p.user_id
          WHERE p.reset_token_hash = $1
            AND p.used_at IS NULL
            AND p.reset_token_expires_at > NOW()
            AND u.is_active = TRUE
          FOR UPDATE OF p`,
        [sha256(reset_token)]
      );
      if (!rows[0]) return { error: AppError.badRequest('Invalid or expired reset token') };
      otpRow = rows[0];
    } else {
      const { row, error } = await checkOtp(client, email, otp);
      if (error) return { error };
      otpRow = row;
    }

    await updatePasswordAndRevokeSessions(client, otpRow.user_id, new_password);
    // Invalidate this and every other outstanding code for the user.
    await client.query('UPDATE password_reset_otps SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [
      otpRow.user_id,
    ]);
    return { ok: true };
  });

  if (outcome.error) throw outcome.error;
}

module.exports = {
  registerPatient,
  login,
  refreshTokens,
  logout,
  getMe,
  updateMe,
  setMyPhoto,
  clearMyPhoto,
  changePassword,
  forgotPassword,
  verifyOtp,
  resetPassword,
};
