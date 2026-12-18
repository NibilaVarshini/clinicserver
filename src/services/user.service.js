'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { hashPassword, generateTemporaryPassword } = require('../utils/password.util');
const mailService = require('./mail.service');
const tokenService = require('./token.service');
const { clinicNow } = require('../utils/date-time.util');

/** Columns that are safe to return to clients. password_hash is never selected here. */
const PUBLIC_USER_COLUMNS = `
  u.user_id, u.full_name, u.email, u.phone, u.profile_image,
  u.is_active, u.must_change_password, u.created_at, u.updated_at`;

const ROLES_SUBQUERY = `
  (SELECT COALESCE(array_agg(r.role_name ORDER BY r.role_name), '{}')
     FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
    WHERE ur.user_id = u.user_id) AS roles`;

const DOCTOR_PROFILE_COLUMNS = `
  doctor_id, specialization, qualification, experience_years,
  registration_number, consultation_fee, created_at`;

const PATIENT_PROFILE_COLUMNS = `
  patient_id, patient_code, date_of_birth, gender, blood_group, address,
  emergency_contact_name, emergency_contact_phone, created_at`;

const RECEPTIONIST_PROFILE_COLUMNS = 'receptionist_id, shift, joined_on, created_at, updated_at';
const NURSE_PROFILE_COLUMNS = 'nurse_id, shift, joined_on, created_at, updated_at';

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

/** Internal use only (login / password checks): includes password_hash. */
async function findByEmailWithHash(email, client = db) {
  const { rows } = await client.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, u.password_hash, ${ROLES_SUBQUERY}
       FROM users u
      WHERE LOWER(u.email) = LOWER($1)
      LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

/** Internal use only: includes password_hash. */
async function findByIdWithHash(userId, client = db) {
  const { rows } = await client.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, u.password_hash, ${ROLES_SUBQUERY}
       FROM users u
      WHERE u.user_id = $1`,
    [userId]
  );
  return rows[0] || null;
}

/** Public user row plus role names. */
async function findById(userId, client = db) {
  const { rows } = await client.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, ${ROLES_SUBQUERY}
       FROM users u
      WHERE u.user_id = $1`,
    [userId]
  );
  return rows[0] || null;
}

/** Removes internal fields before a user object leaves the service layer. */
function toPublicUser(user) {
  if (!user) return null;
  // eslint-disable-next-line no-unused-vars
  const { password_hash, ...rest } = user;
  return rest;
}

async function getRoleId(client, roleName) {
  const { rows } = await client.query('SELECT role_id FROM roles WHERE role_name = $1', [roleName]);
  if (!rows[0]) {
    throw new AppError(`Role "${roleName}" is not configured. Run "npm run migrate".`, 500);
  }
  return rows[0].role_id;
}

/**
 * The user's role-profile ids in one query: { patient_id, doctor_id, receptionist_id, nurse_id }
 * (null for a role the user has no profile for). Clients scope their calls by these.
 */
async function getProfileIds(userId, client = db) {
  const { rows } = await client.query(
    `SELECT pp.patient_id, dp.doctor_id, rp.receptionist_id, np.nurse_id
       FROM users u
       LEFT JOIN patient_profiles pp ON pp.user_id = u.user_id
       LEFT JOIN doctor_profiles dp ON dp.user_id = u.user_id
       LEFT JOIN receptionist_profiles rp ON rp.user_id = u.user_id
       LEFT JOIN nurse_profiles np ON np.user_id = u.user_id
      WHERE u.user_id = $1`,
    [userId]
  );
  const r = rows[0] || {};
  return {
    patient_id: r.patient_id ?? null,
    doctor_id: r.doctor_id ?? null,
    receptionist_id: r.receptionist_id ?? null,
    nurse_id: r.nurse_id ?? null,
  };
}

async function getProfiles(userId, roles, client = db) {
  const profiles = {};
  if (roles.includes(ROLES.DOCTOR)) {
    const { rows } = await client.query(
      `SELECT ${DOCTOR_PROFILE_COLUMNS} FROM doctor_profiles WHERE user_id = $1`,
      [userId]
    );
    profiles.doctor = rows[0] || null;
  }
  if (roles.includes(ROLES.PATIENT)) {
    const { rows } = await client.query(
      `SELECT ${PATIENT_PROFILE_COLUMNS} FROM patient_profiles WHERE user_id = $1`,
      [userId]
    );
    profiles.patient = rows[0] || null;
  }
  if (roles.includes(ROLES.RECEPTIONIST)) {
    const { rows } = await client.query(
      `SELECT ${RECEPTIONIST_PROFILE_COLUMNS} FROM receptionist_profiles WHERE user_id = $1`,
      [userId]
    );
    profiles.receptionist = rows[0] || null;
  }
  if (roles.includes(ROLES.NURSE)) {
    const { rows } = await client.query(`SELECT ${NURSE_PROFILE_COLUMNS} FROM nurse_profiles WHERE user_id = $1`, [
      userId,
    ]);
    profiles.nurse = rows[0] || null;
  }
  return profiles;
}

// ---------------------------------------------------------------------------
// Creation helpers (always called inside a transaction)
// ---------------------------------------------------------------------------

/**
 * Throws 409 listing every conflicting field. Omitted email / phone are not
 * checked. Pass excludeUserId when updating, so a user does not clash with
 * their own current values.
 */
async function assertUniqueContact(client, { email, phone }, excludeUserId = null) {
  if (!email && !phone) return;
  const { rows } = await client.query(
    `SELECT LOWER(email) = LOWER($1::text) AS email_taken, phone = $2::text AS phone_taken
       FROM users
      WHERE (LOWER(email) = LOWER($1::text) OR phone = $2::text)
        AND ($3::bigint IS NULL OR user_id <> $3::bigint)`,
    [email || null, phone || null, excludeUserId]
  );
  const errors = [];
  if (rows.some((r) => r.email_taken)) errors.push({ field: 'email', message: 'Email is already registered' });
  if (rows.some((r) => r.phone_taken)) errors.push({ field: 'phone', message: 'Phone number is already registered' });
  if (errors.length) throw AppError.conflict('An account with these details already exists', errors);
}

async function insertUser(client, { full_name, email, phone, password_hash, profile_image = null, must_change_password = false }) {
  const { rows } = await client.query(
    `INSERT INTO users (full_name, email, phone, password_hash, profile_image, is_active, must_change_password)
     VALUES ($1, LOWER($2), $3, $4, $5, TRUE, $6)
     RETURNING user_id, full_name, email, phone, profile_image, is_active, must_change_password, created_at, updated_at`,
    [full_name, email, phone, password_hash, profile_image, must_change_password]
  );
  return rows[0];
}

async function assignRole(client, userId, roleName) {
  const roleId = await getRoleId(client, roleName);
  await client.query(
    `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)
     ON CONFLICT (user_id, role_id) DO NOTHING`,
    [userId, roleId]
  );
}

/**
 * Creates a staff account (Doctor / Receptionist / Nurse) with a temporary
 * password. User, role assignment and the role's profile are written in one
 * transaction. A receptionist's or nurse's joined_on defaults to today's
 * clinic date.
 */
async function createStaffAccount(roleName, data) {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const result = await db.withTransaction(async (client) => {
    await assertUniqueContact(client, data);

    if (roleName === ROLES.DOCTOR) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM doctor_profiles WHERE LOWER(registration_number) = LOWER($1)',
        [data.registration_number]
      );
      if (rowCount) {
        throw AppError.conflict('An account with these details already exists', [
          { field: 'registration_number', message: 'Registration number is already in use' },
        ]);
      }
    }

    const user = await insertUser(client, {
      full_name: data.full_name,
      email: data.email,
      phone: data.phone,
      profile_image: data.profile_image || null,
      password_hash: passwordHash,
      must_change_password: true,
    });
    await assignRole(client, user.user_id, roleName);

    let profile = null;
    if (roleName === ROLES.DOCTOR) {
      const { rows } = await client.query(
        `INSERT INTO doctor_profiles
           (user_id, specialization, qualification, experience_years, registration_number, consultation_fee)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${DOCTOR_PROFILE_COLUMNS}`,
        [
          user.user_id,
          data.specialization,
          data.qualification,
          data.experience_years,
          data.registration_number,
          data.consultation_fee,
        ]
      );
      profile = rows[0];
    } else if (roleName === ROLES.RECEPTIONIST) {
      const { rows } = await client.query(
        `INSERT INTO receptionist_profiles (user_id, shift, joined_on)
         VALUES ($1, $2, $3)
         RETURNING ${RECEPTIONIST_PROFILE_COLUMNS}`,
        [user.user_id, data.shift || null, data.joined_on || clinicNow().date]
      );
      profile = rows[0];
    } else if (roleName === ROLES.NURSE) {
      const { rows } = await client.query(
        `INSERT INTO nurse_profiles (user_id, shift, joined_on)
         VALUES ($1, $2, $3)
         RETURNING ${NURSE_PROFILE_COLUMNS}`,
        [user.user_id, data.shift || null, data.joined_on || clinicNow().date]
      );
      profile = rows[0];
    }

    return { user: { ...user, roles: [roleName] }, profile };
  });

  mailService.sendAccountCredentials({
    to: result.user.email,
    fullName: result.user.full_name,
    role: roleName,
    temporaryPassword,
  });

  return { ...result, temporaryPassword };
}

// ---------------------------------------------------------------------------
// Admin queries
// ---------------------------------------------------------------------------

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

async function listUsers({ page, limit, role, is_active, search }) {
  const conditions = [];
  const params = [];

  if (role) {
    params.push(role);
    conditions.push(`EXISTS (
      SELECT 1 FROM user_roles ur2 JOIN roles r2 ON r2.role_id = ur2.role_id
       WHERE ur2.user_id = u.user_id AND r2.role_name = $${params.length})`);
  }
  if (typeof is_active === 'boolean') {
    params.push(is_active);
    conditions.push(`u.is_active = $${params.length}`);
  }
  if (search) {
    params.push(`%${escapeLike(search)}%`);
    const p = `$${params.length}`;
    conditions.push(`(u.full_name ILIKE ${p} OR u.email ILIKE ${p} OR u.phone ILIKE ${p})`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM users u ${where}`, params);
  const total = countResult.rows[0].total;

  const offset = (page - 1) * limit;
  const { rows } = await db.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, ${ROLES_SUBQUERY}
       FROM users u
       ${where}
      ORDER BY u.created_at DESC, u.user_id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  return {
    users: rows,
    meta: { page, limit, total, total_pages: Math.ceil(total / limit) },
  };
}

async function getUserDetails(userId) {
  const user = await findById(userId);
  if (!user) throw AppError.notFound('User not found');
  const profiles = await getProfiles(userId, user.roles);
  return { ...user, profiles };
}

async function setUserStatus(actingUserId, userId, isActive) {
  if (!isActive && Number(actingUserId) === Number(userId)) {
    throw AppError.badRequest('You cannot deactivate your own account');
  }

  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE users SET is_active = $1, updated_at = NOW()
        WHERE user_id = $2
        RETURNING user_id`,
      [isActive, userId]
    );
    if (!rows[0]) throw AppError.notFound('User not found');

    if (!isActive) await tokenService.revokeAllForUser(userId, client);

    return findById(userId, client);
  });
}

module.exports = {
  PUBLIC_USER_COLUMNS,
  findByEmailWithHash,
  findByIdWithHash,
  findById,
  toPublicUser,
  getRoleId,
  getProfiles,
  getProfileIds,
  assertUniqueContact,
  insertUser,
  assignRole,
  createStaffAccount,
  listUsers,
  getUserDetails,
  setUserStatus,
  escapeLike,
};
