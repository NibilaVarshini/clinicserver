'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');

/**
 * Builds the "actor" for a request from the authenticated user (req.user, set
 * by authenticateToken from the verified JWT and the database).
 *
 * patientId / doctorId / nurseId always come from the user's own profile, never from
 * the request body, query or URL.
 *
 * @returns {Promise<{ userId: number, role: string, patientId: number|null, doctorId: number|null, nurseId: number|null }>}
 */
async function resolveActor(user) {
  const actor = { userId: user.user_id, role: user.active_role, patientId: null, doctorId: null, nurseId: null };

  if (actor.role === ROLES.PATIENT) {
    const { rows } = await db.query('SELECT patient_id FROM patient_profiles WHERE user_id = $1', [user.user_id]);
    if (!rows[0]) throw AppError.forbidden('No patient profile is linked to this account. Please contact the clinic.');
    actor.patientId = rows[0].patient_id;
  } else if (actor.role === ROLES.DOCTOR) {
    const { rows } = await db.query('SELECT doctor_id FROM doctor_profiles WHERE user_id = $1', [user.user_id]);
    if (!rows[0]) throw AppError.forbidden('No doctor profile is linked to this account. Please contact the clinic.');
    actor.doctorId = rows[0].doctor_id;
  } else if (actor.role === ROLES.NURSE) {
    const { rows } = await db.query('SELECT nurse_id FROM nurse_profiles WHERE user_id = $1', [user.user_id]);
    if (!rows[0]) throw AppError.forbidden('No nurse profile is linked to this account. Please contact the clinic.');
    actor.nurseId = rows[0].nurse_id;
  }

  return actor;
}

// A Nurse is deliberately not staff: staff may book, cancel and change appointment statuses.
const isStaff = (actor) => actor.role === ROLES.ADMIN || actor.role === ROLES.RECEPTIONIST;

module.exports = { resolveActor, isStaff };
