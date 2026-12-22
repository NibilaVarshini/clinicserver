'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { STATUS } = require('../config/appointment-status');
const { hashPassword, generateTemporaryPassword } = require('../utils/password.util');
const { generatePatientCode } = require('../utils/patient-code.util');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { clinicNow } = require('../utils/date-time.util');
const userService = require('./user.service');
const mailService = require('./mail.service');
const appointmentService = require('./appointment.service');
const vitalsService = require('./vitals.service');
const { isStaff } = require('./actor.service');

/** Columns returned for a patient. Never includes password_hash or other auth secrets. */
const PATIENT_COLUMNS = `
  p.patient_id, p.patient_code, p.user_id,
  u.full_name, u.email, u.phone, u.profile_image,
  p.date_of_birth, p.gender, p.blood_group, p.address,
  p.emergency_contact_name, p.emergency_contact_phone,
  p.allergies, p.medical_history,
  u.is_active, CASE WHEN u.is_active THEN 'active' ELSE 'inactive' END AS account_status,
  u.must_change_password, p.created_at AS registered_at, u.updated_at`;

const PATIENT_FROM = 'FROM patient_profiles p JOIN users u ON u.user_id = p.user_id';

const RETURNING_PROFILE = `patient_id, patient_code, date_of_birth, gender, blood_group, address,
  emergency_contact_name, emergency_contact_phone, created_at`;

function toIsoDate(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

/**
 * Creates the user, Patient role and patient profile. Must run inside a
 * transaction. Used by public self-registration and by staff registration.
 * The role is always Patient and is never taken from the request.
 */
async function createPatientRecord(client, data, { passwordHash, mustChangePassword = false }) {
  await userService.assertUniqueContact(client, data);

  const user = await userService.insertUser(client, {
    full_name: data.full_name,
    email: data.email,
    phone: data.phone,
    password_hash: passwordHash,
    must_change_password: mustChangePassword,
  });
  await userService.assignRole(client, user.user_id, ROLES.PATIENT);

  const patientCode = await generatePatientCode(client);
  const { rows } = await client.query(
    `INSERT INTO patient_profiles
       (user_id, patient_code, date_of_birth, gender, blood_group, address,
        emergency_contact_name, emergency_contact_phone)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING ${RETURNING_PROFILE}`,
    [
      user.user_id,
      patientCode,
      toIsoDate(data.date_of_birth),
      data.gender,
      data.blood_group,
      data.address,
      data.emergency_contact_name,
      data.emergency_contact_phone,
    ]
  );

  return { user: { ...user, roles: [ROLES.PATIENT] }, patient_profile: rows[0] };
}

/**
 * Registration by Admin / Receptionist. Without a password, a temporary one
 * is generated, returned once and e-mailed. Either way the patient must change
 * it at first login.
 */
async function createPatientByStaff(data) {
  const generated = !data.password;
  const password = data.password || generateTemporaryPassword();
  const passwordHash = await hashPassword(password);

  const result = await db.withTransaction((client) =>
    createPatientRecord(client, data, { passwordHash, mustChangePassword: true })
  );

  if (generated) {
    mailService.sendAccountCredentials({
      to: result.user.email,
      fullName: result.user.full_name,
      role: ROLES.PATIENT,
      temporaryPassword: password,
    });
  }

  return { ...result, temporaryPassword: generated ? password : null };
}

// ---------------------------------------------------------------------------
// Access rules
// ---------------------------------------------------------------------------

/**
 * Throws 404 unless the actor may see this patient:
 * staff and nurses always; a patient only themselves; a doctor only patients
 * they have a (non-cancelled) appointment with. Routes decide which reads a
 * nurse gets (the basic profile only, never the chart).
 */
async function assertCanViewPatient(actor, patientId, client = db) {
  if (isStaff(actor) || actor.role === ROLES.NURSE) return;
  if (actor.role === ROLES.PATIENT && actor.patientId === patientId) return;
  if (actor.role === ROLES.DOCTOR) {
    const { rowCount } = await client.query(
      `SELECT 1 FROM appointments
        WHERE patient_id = $1 AND doctor_id = $2 AND status <> $3
        LIMIT 1`,
      [patientId, actor.doctorId, STATUS.CANCELLED]
    );
    if (rowCount) return;
  }
  throw AppError.notFound('Patient not found');
}

/**
 * Staff always; a patient only themselves; a doctor only patients they have
 * a (non-cancelled) appointment with, the same scope as viewing.
 */
async function assertCanEditPatient(actor, patientId, client = db) {
  if (isStaff(actor)) return;
  if (actor.role === ROLES.PATIENT && actor.patientId === patientId) return;
  if (actor.role === ROLES.DOCTOR) {
    await assertCanViewPatient(actor, patientId, client);
    return;
  }
  throw AppError.notFound('Patient not found');
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function findPatient(patientId, client = db) {
  const { rows } = await client.query(`SELECT ${PATIENT_COLUMNS} ${PATIENT_FROM} WHERE p.patient_id = $1`, [
    patientId,
  ]);
  if (!rows[0]) throw AppError.notFound('Patient not found');
  return rows[0];
}

async function getPatient(actor, patientId) {
  await assertCanViewPatient(actor, patientId);
  return findPatient(patientId);
}

/** Own profile, plus the doctors the patient has (non-cancelled) appointments with. */
async function getMyProfile(actor) {
  const patient = await findPatient(actor.patientId);
  const { rows } = await db.query(
    `SELECT dp.doctor_id, du.full_name, dp.specialization, dp.qualification,
            dp.experience_years, dp.consultation_fee, du.profile_image,
            MAX(a.appointment_date) FILTER (WHERE a.status = $2) AS last_visit_date,
            MIN(a.appointment_date) FILTER (WHERE a.appointment_date >= $4
                                              AND a.status IN ('Booked', 'Confirmed')) AS next_appointment_date,
            COUNT(*)::int AS appointment_count
       FROM appointments a
       JOIN doctor_profiles dp ON dp.doctor_id = a.doctor_id
       JOIN users du ON du.user_id = dp.user_id
      WHERE a.patient_id = $1 AND a.status <> $3
      GROUP BY dp.doctor_id, du.full_name, dp.specialization, dp.qualification,
               dp.experience_years, dp.consultation_fee, du.profile_image
      ORDER BY MAX(a.appointment_date) DESC`,
    [actor.patientId, STATUS.COMPLETED, STATUS.CANCELLED, clinicNow().date]
  );
  return { ...patient, assigned_doctors: rows };
}

/**
 * Paginated patient list. Staff and nurses see every patient; a doctor sees only the
 * patients they have a non-cancelled appointment with (same rule as
 * assertCanViewPatient).
 */
async function listPatients(actor, { page, limit, search, gender, is_active, sort }) {
  const conditions = [];
  const params = [];

  if (actor.role === ROLES.DOCTOR) {
    params.push(actor.doctorId, STATUS.CANCELLED);
    conditions.push(
      `EXISTS (SELECT 1 FROM appointments a
                WHERE a.patient_id = p.patient_id AND a.doctor_id = $${params.length - 1} AND a.status <> $${params.length})`
    );
  } else if (!isStaff(actor) && actor.role !== ROLES.NURSE) {
    throw AppError.forbidden('You do not have permission to perform this action');
  }

  if (search) {
    params.push(`%${userService.escapeLike(search)}%`);
    const p = `$${params.length}`;
    conditions.push(
      `(u.full_name ILIKE ${p} OR p.patient_code ILIKE ${p} OR u.phone ILIKE ${p} OR u.email ILIKE ${p})`
    );
  }
  if (gender) {
    params.push(gender);
    conditions.push(`p.gender = $${params.length}`);
  }
  if (typeof is_active === 'boolean') {
    params.push(is_active);
    conditions.push(`u.is_active = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const direction = sort === 'oldest' ? 'ASC' : 'DESC';

  const countResult = await db.query(`SELECT COUNT(*)::int AS total ${PATIENT_FROM} ${where}`, params);
  const total = countResult.rows[0].total;

  const { rows } = await db.query(
    `SELECT ${PATIENT_COLUMNS} ${PATIENT_FROM} ${where}
      ORDER BY p.created_at ${direction}, p.patient_id ${direction}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, toOffset(page, limit)]
  );

  return { patients: rows, pagination: buildPagination(page, limit, total) };
}

async function listPatientAppointments(actor, patientId, query) {
  await assertCanViewPatient(actor, patientId);
  await findPatient(patientId);
  // Scope still applies: a doctor sees only their own appointments with this patient.
  return appointmentService.listAppointments(actor, { ...query, patient_id: patientId });
}

/**
 * GET /patients/:id/vitals/latest: the newest vitals row, or null. A patient
 * sees vitals only once the consultation is completed (as on the appointment).
 */
async function getLatestVitals(actor, patientId) {
  await assertCanViewPatient(actor, patientId);
  await findPatient(patientId);
  return vitalsService.patientLatestVitals(db, patientId, { completedOnly: actor.role === ROLES.PATIENT });
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

const USER_FIELDS = ['full_name', 'phone'];
const PROFILE_FIELDS = [
  'date_of_birth',
  'gender',
  'blood_group',
  'address',
  'emergency_contact_name',
  'emergency_contact_phone',
  'allergies',
  'medical_history',
];

function buildSet(fields, data) {
  const sets = [];
  const values = [];
  for (const field of fields) {
    if (data[field] === undefined) continue;
    values.push(field === 'date_of_birth' ? toIsoDate(data[field]) : data[field]);
    sets.push(`${field} = $${values.length}`);
  }
  return { sets, values };
}

async function updatePatient(actor, patientId, data) {
  await assertCanEditPatient(actor, patientId);

  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT p.patient_id, p.user_id, u.phone FROM patient_profiles p JOIN users u ON u.user_id = p.user_id WHERE p.patient_id = $1 FOR UPDATE OF p, u',
      [patientId]
    );
    const current = rows[0];
    if (!current) throw AppError.notFound('Patient not found');

    if (data.phone && data.phone !== current.phone) {
      const taken = await client.query('SELECT 1 FROM users WHERE phone = $1 AND user_id <> $2', [
        data.phone,
        current.user_id,
      ]);
      if (taken.rowCount) {
        throw AppError.conflict('An account with these details already exists', [
          { field: 'phone', message: 'Phone number is already registered' },
        ]);
      }
    }

    const userSet = buildSet(USER_FIELDS, data);
    if (userSet.sets.length) {
      await client.query(
        `UPDATE users SET ${userSet.sets.join(', ')}, updated_at = NOW() WHERE user_id = $${userSet.values.length + 1}`,
        [...userSet.values, current.user_id]
      );
    } else {
      await client.query('UPDATE users SET updated_at = NOW() WHERE user_id = $1', [current.user_id]);
    }

    const profileSet = buildSet(PROFILE_FIELDS, data);
    if (profileSet.sets.length) {
      await client.query(
        `UPDATE patient_profiles SET ${profileSet.sets.join(', ')} WHERE patient_id = $${profileSet.values.length + 1}`,
        [...profileSet.values, patientId]
      );
    }

    return findPatient(patientId, client);
  });
}

module.exports = {
  toIsoDate,
  assertCanViewPatient,
  findPatient,
  createPatientRecord,
  createPatientByStaff,
  getPatient,
  getMyProfile,
  listPatients,
  listPatientAppointments,
  getLatestVitals,
  updatePatient,
};
