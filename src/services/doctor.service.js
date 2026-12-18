'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const userService = require('./user.service');
const { escapeLike } = userService;
const { DAY_NAMES, clinicNow, addDays, toMinutes, overlaps } = require('../utils/date-time.util');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');

/** Restricts a users alias to accounts holding the Doctor role. */
const HAS_DOCTOR_ROLE = (userAlias) => `EXISTS (
  SELECT 1 FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
   WHERE ur.user_id = ${userAlias}.user_id AND r.role_name = '${ROLES.DOCTOR}')`;

/** Public doctor fields. Contact details (email, phone) are deliberately not included. */
const DOCTOR_PUBLIC_COLUMNS = `
  dp.doctor_id, u.full_name, dp.specialization, dp.qualification,
  dp.experience_years, dp.consultation_fee, u.profile_image`;

// ---------------------------------------------------------------------------
// Doctors
// ---------------------------------------------------------------------------

async function listDoctors({ search, specialization }) {
  const params = [];
  const conditions = ['u.is_active = TRUE', HAS_DOCTOR_ROLE('u')];

  if (search) {
    params.push(`%${escapeLike(search)}%`);
    conditions.push(`(u.full_name ILIKE $${params.length} OR dp.specialization ILIKE $${params.length})`);
  }
  if (specialization) {
    params.push(`%${escapeLike(specialization)}%`);
    conditions.push(`dp.specialization ILIKE $${params.length}`);
  }

  const { rows } = await db.query(
    `SELECT ${DOCTOR_PUBLIC_COLUMNS}
       FROM doctor_profiles dp
       JOIN users u ON u.user_id = dp.user_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY u.full_name, dp.doctor_id`,
    params
  );
  return rows;
}

/**
 * Returns the doctor when it exists, holds the Doctor role and is active.
 * Throws 404 otherwise (inactive doctors are hidden from booking).
 */
async function getActiveDoctor(doctorId, client = db) {
  const { rows } = await client.query(
    `SELECT ${DOCTOR_PUBLIC_COLUMNS}
       FROM doctor_profiles dp
       JOIN users u ON u.user_id = dp.user_id
      WHERE dp.doctor_id = $1 AND u.is_active = TRUE AND ${HAS_DOCTOR_ROLE('u')}`,
    [doctorId]
  );
  if (!rows[0]) throw AppError.notFound('Doctor not found');
  return rows[0];
}

// ---------------------------------------------------------------------------
// Doctor management (Admin)
// ---------------------------------------------------------------------------

/** Users who currently hold the Doctor role, active or not. Already has a WHERE. */
const DOCTOR_FROM = `
  FROM doctor_profiles dp
  JOIN users u ON u.user_id = dp.user_id
  WHERE ${HAS_DOCTOR_ROLE('u')}`;

/**
 * Full doctor record for admins. Never includes password_hash.
 * doctor_profiles predates the migrations and may lack updated_at, so
 * users.updated_at is the record's timestamp (bumped on every update).
 */
const DOCTOR_ADMIN_COLUMNS = `
  dp.doctor_id, u.user_id, u.full_name, u.email, u.phone, u.profile_image,
  dp.specialization, dp.qualification, dp.experience_years, dp.registration_number,
  dp.consultation_fee, u.is_active,
  CASE WHEN u.is_active THEN 'active' ELSE 'inactive' END AS status,
  u.must_change_password, u.created_at, u.updated_at`;

const SORTS = {
  newest: 'u.created_at DESC, dp.doctor_id DESC',
  oldest: 'u.created_at ASC, dp.doctor_id ASC',
  name: 'LOWER(u.full_name) ASC, dp.doctor_id ASC',
};

/** DOCTOR_FROM already has a WHERE, so extra conditions are AND-ed on. */
const andWhere = (q) => (q.conditions.length ? `AND ${q.conditions.join(' AND ')}` : '');

const blankToNull = (v) => (v === '' ? null : v);

async function listDoctorsAdmin({ page, limit, search, is_active, specialization, sort }) {
  const q = conditionBuilder();
  if (search) {
    const term = `%${escapeLike(search)}%`;
    q.add(
      `(u.full_name ILIKE ? OR u.email ILIKE ? OR u.phone ILIKE ?
        OR dp.specialization ILIKE ? OR dp.registration_number ILIKE ?)`,
      term, term, term, term, term
    );
  }
  if (typeof is_active === 'boolean') q.add('u.is_active = ?', is_active);
  if (specialization) q.add('dp.specialization ILIKE ?', `%${escapeLike(specialization)}%`);

  const countResult = await db.query(`SELECT COUNT(*)::int AS total ${DOCTOR_FROM} ${andWhere(q)}`, q.params);
  const { rows } = await db.query(
    `SELECT ${DOCTOR_ADMIN_COLUMNS} ${DOCTOR_FROM} ${andWhere(q)}
      ORDER BY ${SORTS[sort] || SORTS.newest}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return { doctors: rows, pagination: buildPagination(page, limit, countResult.rows[0].total) };
}

/** 404 unless the ID belongs to a user who currently holds the Doctor role (active or not). */
async function getDoctorRecord(doctorId, client = db, { forUpdate = false } = {}) {
  const { rows } = await client.query(
    `SELECT ${DOCTOR_ADMIN_COLUMNS} ${DOCTOR_FROM} AND dp.doctor_id = $1${forUpdate ? ' FOR UPDATE OF dp' : ''}`,
    [doctorId]
  );
  if (!rows[0]) throw AppError.notFound('Doctor not found');
  return rows[0];
}

/** Admins see the full record (inactive included); other roles the public profile of active doctors. */
async function getDoctorForViewer(doctorId, activeRole) {
  return activeRole === ROLES.ADMIN ? getDoctorRecord(doctorId) : getActiveDoctor(doctorId);
}

/** Creates the account, role and profile; returns the temporary password once. */
async function createDoctor(data) {
  const { profile, temporaryPassword } = await userService.createStaffAccount(ROLES.DOCTOR, data);
  const doctor = await getDoctorRecord(profile.doctor_id);
  return { doctor, temporaryPassword };
}

const USER_FIELDS = ['full_name', 'email', 'phone', 'profile_image'];
const PROFILE_FIELDS = ['specialization', 'qualification', 'experience_years', 'registration_number', 'consultation_fee'];

/** Builds "col = $n" pairs for the fields present in `body`. */
function setClause(body, fields, transform = {}) {
  const sets = [];
  const values = [];
  for (const f of fields) {
    if (body[f] === undefined) continue;
    values.push(blankToNull(body[f]));
    sets.push(`${f} = ${transform[f] ? transform[f](`$${values.length}`) : `$${values.length}`}`);
  }
  return { sets, values };
}

/** 409 when another doctor already uses this registration number (case-insensitive). */
async function assertUniqueRegistrationNumber(client, registrationNumber, excludeDoctorId) {
  const { rowCount } = await client.query(
    'SELECT 1 FROM doctor_profiles WHERE LOWER(registration_number) = LOWER($1) AND doctor_id <> $2',
    [registrationNumber, excludeDoctorId]
  );
  if (rowCount) {
    throw AppError.conflict('An account with these details already exists', [
      { field: 'registration_number', message: 'Registration number is already in use' },
    ]);
  }
}

/** Partial update of account (users) and professional details (doctor_profiles). */
async function updateDoctor(doctorId, body) {
  await db.withTransaction(async (client) => {
    const current = await getDoctorRecord(doctorId, client, { forUpdate: true });

    const changed = {};
    if (body.email && body.email.toLowerCase() !== (current.email || '').toLowerCase()) changed.email = body.email;
    if (body.phone && body.phone !== current.phone) changed.phone = body.phone;
    await userService.assertUniqueContact(client, changed, current.user_id);

    if (
      body.registration_number &&
      body.registration_number.toLowerCase() !== (current.registration_number || '').toLowerCase()
    ) {
      await assertUniqueRegistrationNumber(client, body.registration_number, current.doctor_id);
    }

    const profile = setClause(body, PROFILE_FIELDS);
    if (profile.sets.length) {
      await client.query(
        `UPDATE doctor_profiles SET ${profile.sets.join(', ')} WHERE doctor_id = $${profile.values.length + 1}`,
        [...profile.values, current.doctor_id]
      );
    }

    // Always bump users.updated_at: it is the doctor record's timestamp.
    // Emails are stored lower-case, as at creation.
    const user = setClause(body, USER_FIELDS, { email: (p) => `LOWER(${p})` });
    await client.query(
      `UPDATE users SET ${[...user.sets, 'updated_at = NOW()'].join(', ')} WHERE user_id = $${user.values.length + 1}`,
      [...user.values, current.user_id]
    );
  });
  return getDoctorRecord(doctorId);
}

/** Deactivating revokes every session; an admin cannot deactivate their own account. */
async function setDoctorStatus(actingUserId, doctorId, isActive) {
  const current = await getDoctorRecord(doctorId);
  await userService.setUserStatus(actingUserId, current.user_id, isActive);
  return getDoctorRecord(doctorId);
}

// ---------------------------------------------------------------------------
// Weekly availability
// ---------------------------------------------------------------------------

const toAvailability = (row) => ({
  availability_id: row.availability_id,
  day_of_week: row.day_of_week,
  day_name: DAY_NAMES[row.day_of_week],
  start_time: row.start_time,
  end_time: row.end_time,
  is_available: row.is_available !== false,
});

async function getAvailability(doctorId) {
  const doctor = await getActiveDoctor(doctorId);
  const { rows } = await db.query(
    `SELECT availability_id, day_of_week, start_time, end_time, is_available
       FROM doctor_availability
      WHERE doctor_id = $1
      ORDER BY day_of_week, start_time`,
    [doctorId]
  );
  return { doctor_id: doctor.doctor_id, doctor_name: doctor.full_name, availability: rows.map(toAvailability) };
}

/**
 * Replaces a doctor's whole weekly schedule in one transaction.
 * Rows with is_available = false mark blocked periods (e.g. a lunch break)
 * inside an available window. Days without rows are days off.
 */
async function replaceAvailability(doctorId, entries) {
  // Reject overlapping windows of the same kind on the same day.
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = entries[i];
      const b = entries[j];
      if (
        a.day_of_week === b.day_of_week &&
        a.is_available === b.is_available &&
        overlaps(toMinutes(a.start_time), toMinutes(a.end_time), toMinutes(b.start_time), toMinutes(b.end_time))
      ) {
        throw AppError.validation([
          {
            field: `availability.${j}`,
            message: `${DAY_NAMES[b.day_of_week]} ${b.start_time}-${b.end_time} overlaps ${a.start_time}-${a.end_time}`,
            location: 'body',
          },
        ]);
      }
    }
  }

  return db.withTransaction(async (client) => {
    // Lock the doctor so two admins cannot interleave replacements.
    const { rows } = await client.query('SELECT doctor_id FROM doctor_profiles WHERE doctor_id = $1 FOR UPDATE', [
      doctorId,
    ]);
    if (!rows[0]) throw AppError.notFound('Doctor not found');

    await client.query('DELETE FROM doctor_availability WHERE doctor_id = $1', [doctorId]);

    const saved = [];
    for (const e of entries) {
      const result = await client.query(
        `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, is_available)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING availability_id, day_of_week, start_time, end_time, is_available`,
        [doctorId, e.day_of_week, e.start_time, e.end_time, e.is_available]
      );
      saved.push(result.rows[0]);
    }
    saved.sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time));
    return { doctor_id: doctorId, availability: saved.map(toAvailability) };
  });
}

/**
 * Working windows of a doctor for one weekday, in minutes:
 * { available: [[start, end], ...], blocked: [[start, end], ...] }.
 */
async function getDayWindows(client, doctorId, dayOfWeek) {
  const { rows } = await client.query(
    `SELECT start_time, end_time, is_available
       FROM doctor_availability
      WHERE doctor_id = $1 AND day_of_week = $2
      ORDER BY start_time`,
    [doctorId, dayOfWeek]
  );
  const windows = { available: [], blocked: [] };
  for (const r of rows) {
    windows[r.is_available === false ? 'blocked' : 'available'].push([toMinutes(r.start_time), toMinutes(r.end_time)]);
  }
  return windows;
}

// ---------------------------------------------------------------------------
// Clinic holidays
// ---------------------------------------------------------------------------

async function getHoliday(client, date) {
  const { rows } = await client.query(
    'SELECT holiday_id, holiday_date, description FROM clinic_holidays WHERE holiday_date = $1',
    [date]
  );
  return rows[0] || null;
}

async function listHolidays({ from_date, to_date }) {
  const from = from_date || clinicNow().date;
  const to = to_date || addDays(from, 365);
  const { rows } = await db.query(
    `SELECT holiday_id, holiday_date, description, created_at
       FROM clinic_holidays
      WHERE holiday_date BETWEEN $1 AND $2
      ORDER BY holiday_date`,
    [from, to]
  );
  return { from_date: from, to_date: to, holidays: rows };
}

/** Adds a holiday. Existing appointments on that day are not cancelled; their count is returned so staff can act. */
async function createHoliday({ holiday_date, description }) {
  const { rows } = await db.query(
    `INSERT INTO clinic_holidays (holiday_date, description)
     VALUES ($1, $2)
     ON CONFLICT (holiday_date) DO NOTHING
     RETURNING holiday_id, holiday_date, description, created_at`,
    [holiday_date, description || null]
  );
  if (!rows[0]) {
    throw AppError.conflict('A holiday already exists on this date', [
      { field: 'holiday_date', message: 'holiday_date already exists' },
    ]);
  }
  const affected = await db.query(
    `SELECT COUNT(*)::int AS n FROM appointments
      WHERE appointment_date = $1 AND status NOT IN ('Cancelled', 'Completed', 'No Show')`,
    [holiday_date]
  );
  return { holiday: rows[0], affected_appointments: affected.rows[0].n };
}

async function deleteHoliday(holidayId) {
  const { rowCount } = await db.query('DELETE FROM clinic_holidays WHERE holiday_id = $1', [holidayId]);
  if (!rowCount) throw AppError.notFound('Holiday not found');
}

module.exports = {
  HAS_DOCTOR_ROLE,
  listDoctors,
  getActiveDoctor,
  listDoctorsAdmin,
  getDoctorRecord,
  getDoctorForViewer,
  createDoctor,
  assertUniqueRegistrationNumber,
  updateDoctor,
  setDoctorStatus,
  getAvailability,
  replaceAvailability,
  getDayWindows,
  getHoliday,
  listHolidays,
  createHoliday,
  deleteHoliday,
};
