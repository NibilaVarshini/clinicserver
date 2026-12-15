'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { STATUS: APPOINTMENT_STATUS } = require('../config/appointment-status');
const {
  CONSULTATION_STATUS,
  CONSULTABLE_APPOINTMENT_STATUSES,
} = require('../config/consultation-status');
const { insertHistory } = require('./appointment.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { buildVersionHistory } = require('../utils/version-history.util');
const { clinicNow, daysBetween } = require('../utils/date-time.util');

const { COMPLETED } = CONSULTATION_STATUS;

/** Clinical text columns a client may write (same names in the API and the table). */
const TEXT_FIELDS = Object.freeze([
  'chief_complaint',
  'diagnosis',
  'observations',
  'doctor_notes',
  'treatment_recommendations',
]);
const VITAL_FIELDS = Object.freeze(['blood_pressure', 'pulse_rate', 'temperature', 'weight', 'height', 'pain_level']);

// ---------------------------------------------------------------------------
// Shared query and mapping
// ---------------------------------------------------------------------------

const CONSULTATION_FROM = `
  FROM consultations c
  JOIN appointments a ON a.appointment_id = c.appointment_id
  JOIN patient_profiles pp ON pp.patient_id = c.patient_id
  JOIN users pu ON pu.user_id = pp.user_id
  JOIN doctor_profiles dp ON dp.doctor_id = c.doctor_id
  JOIN users du ON du.user_id = dp.user_id
  LEFT JOIN LATERAL (
    SELECT v.blood_pressure, v.pulse_rate, v.temperature, v.weight, v.height, v.pain_level, v.recorded_at
      FROM patient_vitals v
     WHERE v.consultation_id = c.consultation_id
     ORDER BY v.recorded_at DESC, v.vital_id DESC
     LIMIT 1
  ) vt ON TRUE`;

const CONSULTATION_COLUMNS = `
  c.consultation_id, c.appointment_id, c.consultation_date, c.status, c.version,
  c.chief_complaint, c.symptoms, c.diagnosis, c.observations, c.doctor_notes,
  c.treatment_recommendations, c.mobility_assessment,
  vt.blood_pressure, vt.pulse_rate, vt.temperature, vt.weight, vt.height, vt.pain_level,
  vt.recorded_at AS vitals_recorded_at,
  a.appointment_date, a.start_time, a.end_time, a.appointment_type, a.status AS appointment_status,
  c.patient_id, pp.patient_code, pu.full_name AS patient_name, pp.gender AS patient_gender,
  pp.date_of_birth AS patient_date_of_birth,
  c.doctor_id, du.full_name AS doctor_name, dp.specialization AS doctor_specialization,
  dp.qualification AS doctor_qualification,
  (SELECT MIN(p.prescription_id) FROM prescriptions p WHERE p.consultation_id = c.consultation_id) AS prescription_id,
  c.completed_at, c.created_by, c.updated_by, c.created_at, c.updated_at`;

/** consultations.symptoms is TEXT: one symptom per line. */
const symptomsToText = (list) => (list && list.length ? list.join('\n') : null);
const symptomsFromText = (value) =>
  value
    ? String(value)
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

const blankToNull = (v) => (v === '' ? null : v);

function vitalsFrom(row) {
  const v = Object.fromEntries(VITAL_FIELDS.map((f) => [f, row[f] ?? null]));
  return Object.values(v).some((x) => x !== null) ? v : null;
}

/** The clinical content of a consultation: what a version snapshot holds. */
function clinicalData(row, vitals) {
  return {
    chief_complaint: row.chief_complaint,
    symptoms: symptomsFromText(row.symptoms),
    diagnosis: row.diagnosis,
    observations: row.observations,
    doctor_notes: row.doctor_notes,
    treatment_recommendations: row.treatment_recommendations,
    mobility_assessment: row.mobility_assessment,
    vitals,
    status: row.status,
    updated_at: row.updated_at,
    updated_by: row.updated_by,
  };
}

function toConsultation(row) {
  return {
    consultation_id: row.consultation_id,
    appointment_id: row.appointment_id,
    consultation_date: row.consultation_date,
    status: row.status,
    version: row.version,
    ...clinicalData(row, vitalsFrom(row)),
    vitals_recorded_at: row.vitals_recorded_at,
    appointment: {
      appointment_id: row.appointment_id,
      appointment_date: row.appointment_date,
      start_time: row.start_time,
      end_time: row.end_time,
      appointment_type: row.appointment_type,
      status: row.appointment_status,
    },
    patient: {
      patient_id: row.patient_id,
      patient_code: row.patient_code,
      full_name: row.patient_name,
      gender: row.patient_gender,
      date_of_birth: row.patient_date_of_birth,
    },
    doctor: {
      doctor_id: row.doctor_id,
      full_name: row.doctor_name,
      specialization: row.doctor_specialization,
      qualification: row.doctor_qualification,
    },
    prescription_id: row.prescription_id,
    completed_at: row.completed_at,
    created_by: row.created_by,
    created_at: row.created_at,
  };
}

/**
 * Limits a query to the consultations the actor may read. Patients see only
 * their own Completed consultations (no drafts); doctors see their own.
 */
function applyScope(q, actor) {
  if (actor.role === ROLES.ADMIN) return;
  if (actor.role === ROLES.DOCTOR) q.add('c.doctor_id = ?', actor.doctorId);
  else if (actor.role === ROLES.PATIENT) q.add('c.patient_id = ? AND c.status = ?', actor.patientId, COMPLETED);
  else q.add('FALSE');
}

function applyFilters(q, f) {
  if (f.patient_id) q.add('c.patient_id = ?', f.patient_id);
  if (f.doctor_id) q.add('c.doctor_id = ?', f.doctor_id);
  if (f.appointment_id) q.add('c.appointment_id = ?', f.appointment_id);
  if (f.status) q.add('c.status = ?', f.status);
  if (f.from_date) q.add('a.appointment_date >= ?', f.from_date);
  if (f.to_date) q.add('a.appointment_date <= ?', f.to_date);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function listConsultations(actor, filters) {
  const { page, limit } = filters;
  const q = conditionBuilder();
  applyScope(q, actor);
  applyFilters(q, filters);
  const direction = filters.sort === 'asc' ? 'ASC' : 'DESC';

  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total
       FROM consultations c JOIN appointments a ON a.appointment_id = c.appointment_id
       ${q.where()}`,
    q.params
  );
  const { rows } = await db.query(
    `SELECT ${CONSULTATION_COLUMNS} ${CONSULTATION_FROM} ${q.where()}
      ORDER BY a.appointment_date ${direction}, a.start_time ${direction}, c.consultation_id ${direction}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return {
    consultations: rows.map(toConsultation),
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

/** One consultation within the actor's read scope; out-of-scope IDs are 404 so they cannot be probed. */
async function findScoped(client, actor, consultationId) {
  const q = conditionBuilder();
  q.add('c.consultation_id = ?', consultationId);
  applyScope(q, actor);
  const { rows } = await client.query(`SELECT ${CONSULTATION_COLUMNS} ${CONSULTATION_FROM} ${q.where()}`, q.params);
  if (!rows[0]) throw AppError.notFound('Consultation not found');
  return rows[0];
}

async function getConsultationDetails(actor, consultationId, client = db) {
  const row = await findScoped(client, actor, consultationId);
  const consultation = toConsultation(row);

  const [prescription, authors] = await Promise.all([
    row.prescription_id
      ? client.query(
          `SELECT p.prescription_id, p.prescribed_date, p.version, p.general_instructions,
                  (SELECT COUNT(*)::int FROM prescription_items i WHERE i.prescription_id = p.prescription_id) AS item_count
             FROM prescriptions p WHERE p.prescription_id = $1`,
          [row.prescription_id]
        )
      : { rows: [] },
    client.query('SELECT user_id, full_name FROM users WHERE user_id = ANY($1::bigint[])', [
      [row.created_by, row.updated_by].filter(Boolean),
    ]),
  ]);

  const names = new Map(authors.rows.map((u) => [u.user_id, u.full_name]));
  const person = (userId) => (userId ? { user_id: userId, full_name: names.get(userId) || null } : null);
  consultation.created_by = person(row.created_by);
  consultation.updated_by = person(row.updated_by);
  consultation.prescription = prescription.rows[0] || null;
  return consultation;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

const canWrite = (actor) => actor.role === ROLES.ADMIN || actor.role === ROLES.DOCTOR;

/**
 * Locks and returns the raw consultations row for a write. Admin may write any
 * consultation; a doctor only their own (others are reported as 404).
 */
async function lockForWrite(client, actor, consultationId) {
  const { rows } = await client.query('SELECT * FROM consultations WHERE consultation_id = $1 FOR UPDATE', [
    consultationId,
  ]);
  const row = rows[0];
  if (!row || (actor.role === ROLES.DOCTOR && row.doctor_id !== actor.doctorId) || !canWrite(actor)) {
    throw AppError.notFound('Consultation not found');
  }
  return row;
}

async function latestVitals(client, consultationId) {
  const { rows } = await client.query(
    `SELECT vital_id, ${VITAL_FIELDS.join(', ')} FROM patient_vitals
      WHERE consultation_id = $1 ORDER BY recorded_at DESC, vital_id DESC LIMIT 1`,
    [consultationId]
  );
  return rows[0] || null;
}

/**
 * Stores the consultation's vitals. One row per consultation: an existing
 * row is updated with the fields sent (others kept), otherwise one is inserted.
 */
async function saveVitals(client, consultationId, patientId, vitals) {
  if (!vitals) return;
  const values = Object.fromEntries(
    VITAL_FIELDS.filter((f) => vitals[f] !== undefined).map((f) => [f, blankToNull(vitals[f])])
  );
  const keys = Object.keys(values);
  if (!keys.length) return;

  const existing = await latestVitals(client, consultationId);
  if (existing) {
    const sets = keys.map((k, i) => `${k} = $${i + 1}`);
    await client.query(
      `UPDATE patient_vitals SET ${sets.join(', ')}, recorded_at = NOW() WHERE vital_id = $${keys.length + 1}`,
      [...keys.map((k) => values[k]), existing.vital_id]
    );
  } else {
    const cols = ['consultation_id', 'patient_id', ...keys];
    await client.query(
      `INSERT INTO patient_vitals (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
      [consultationId, patientId, ...keys.map((k) => values[k])]
    );
  }
}

/** Column values for the clinical fields present in `body`. */
function clinicalColumns(body) {
  const cols = {};
  for (const f of TEXT_FIELDS) if (body[f] !== undefined) cols[f] = blankToNull(body[f]);
  if (body.symptoms !== undefined) cols.symptoms = symptomsToText(body.symptoms);
  if (body.mobility_assessment !== undefined) {
    cols.mobility_assessment = body.mobility_assessment === null ? null : JSON.stringify(body.mobility_assessment);
  }
  return cols;
}

async function moveAppointment(client, appointment, newStatus, actor, remarks) {
  await client.query('UPDATE appointments SET status = $1, updated_at = NOW() WHERE appointment_id = $2', [
    newStatus,
    appointment.appointment_id,
  ]);
  await insertHistory(client, {
    appointmentId: appointment.appointment_id,
    oldStatus: appointment.status,
    newStatus,
    changedBy: actor.userId,
    remarks,
  });
}

/**
 * Records the consultation for an appointment. The patient and doctor are
 * taken from the appointment. A Checked In appointment moves to
 * In Consultation in the same transaction.
 */
async function createConsultation(actor, body) {
  const now = clinicNow();

  const consultationId = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT appointment_id, patient_id, doctor_id, appointment_date, status
         FROM appointments WHERE appointment_id = $1 FOR UPDATE`,
      [body.appointment_id]
    );
    const appointment = rows[0];
    if (!appointment || (actor.role === ROLES.DOCTOR && appointment.doctor_id !== actor.doctorId)) {
      throw AppError.notFound('Appointment not found');
    }

    if (!CONSULTABLE_APPOINTMENT_STATUSES.includes(appointment.status)) {
      throw AppError.conflict(
        `A consultation cannot be recorded for a "${appointment.status}" appointment. ` +
          `Allowed: ${CONSULTABLE_APPOINTMENT_STATUSES.join(', ')}.`
      );
    }
    const existing = await client.query('SELECT consultation_id FROM consultations WHERE appointment_id = $1', [
      appointment.appointment_id,
    ]);
    if (existing.rows[0]) {
      throw AppError.conflict('A consultation already exists for this appointment', [
        {
          field: 'appointment_id',
          message: `Consultation ${existing.rows[0].consultation_id} already exists; update it instead`,
        },
      ]);
    }

    if (daysBetween(now.date, appointment.appointment_date) > 0 && actor.role !== ROLES.ADMIN) {
      throw AppError.badRequest('A consultation can only be recorded on or after the appointment date');
    }

    const cols = {
      appointment_id: appointment.appointment_id,
      patient_id: appointment.patient_id,
      doctor_id: appointment.doctor_id,
      status: body.status,
      ...clinicalColumns(body),
      created_by: actor.userId,
      updated_by: actor.userId,
    };
    const names = Object.keys(cols);
    const inserted = await client.query(
      `INSERT INTO consultations (${names.join(', ')}, consultation_date)
       VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}, CURRENT_TIMESTAMP)
       RETURNING consultation_id`,
      names.map((n) => cols[n])
    );
    const id = inserted.rows[0].consultation_id;

    await saveVitals(client, id, appointment.patient_id, body.vitals);

    if (appointment.status === APPOINTMENT_STATUS.CHECKED_IN) {
      await moveAppointment(client, appointment, APPOINTMENT_STATUS.IN_CONSULTATION, actor, 'Consultation started');
    }
    return id;
  });

  return getConsultationDetails(actor, consultationId);
}

/**
 * Partial update. Before completion the record is edited in place. Once it
 * is Completed, the current content is saved to consultation_versions, the
 * version goes up by one and a revision_reason is required.
 */
async function updateConsultation(actor, consultationId, body) {
  await db.withTransaction(async (client) => {
    const row = await lockForWrite(client, actor, consultationId);
    const completed = row.status === COMPLETED;
    let version = row.version;

    if (completed) {
      if (body.status) {
        throw AppError.conflict('A completed consultation cannot be moved back to Draft or In Progress');
      }
      if (!body.revision_reason) {
        throw AppError.validation([
          {
            field: 'revision_reason',
            message: 'revision_reason is required to change a completed consultation',
            location: 'body',
          },
        ]);
      }
      const vitals = await latestVitals(client, row.consultation_id);
      await client.query(
        `INSERT INTO consultation_versions (consultation_id, version, snapshot, revision_reason, changed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          row.consultation_id,
          row.version,
          JSON.stringify(clinicalData(row, vitals ? vitalsFrom(vitals) : null)),
          body.revision_reason,
          actor.userId,
        ]
      );
      version += 1;
    }

    const cols = { ...clinicalColumns(body), version, updated_by: actor.userId };
    if (body.status) cols.status = body.status;
    const names = Object.keys(cols);
    await client.query(
      `UPDATE consultations SET ${names.map((n, i) => `${n} = $${i + 1}`).join(', ')}, updated_at = NOW()
        WHERE consultation_id = $${names.length + 1}`,
      [...names.map((n) => cols[n]), row.consultation_id]
    );

    await saveVitals(client, row.consultation_id, row.patient_id, body.vitals);
  });

  return getConsultationDetails(actor, consultationId);
}

/**
 * Marks the consultation Completed. If its appointment is In Consultation,
 * the appointment moves to Completed in the same transaction.
 */
async function completeConsultation(actor, consultationId) {
  await db.withTransaction(async (client) => {
    const row = await lockForWrite(client, actor, consultationId);
    if (row.status === COMPLETED) throw AppError.conflict('The consultation is already completed');
    if (!row.diagnosis && !row.chief_complaint) {
      throw AppError.validation([
        {
          field: 'diagnosis',
          message: 'Record at least a chief_complaint or a diagnosis before completing the consultation',
          location: 'body',
        },
      ]);
    }

    await client.query(
      `UPDATE consultations
          SET status = $1, completed_at = NOW(), updated_at = NOW(), updated_by = $2
        WHERE consultation_id = $3`,
      [COMPLETED, actor.userId, row.consultation_id]
    );

    const { rows } = await client.query(
      'SELECT appointment_id, status FROM appointments WHERE appointment_id = $1 FOR UPDATE',
      [row.appointment_id]
    );
    if (rows[0]?.status === APPOINTMENT_STATUS.IN_CONSULTATION) {
      await moveAppointment(client, rows[0], APPOINTMENT_STATUS.COMPLETED, actor, 'Consultation completed');
    }
  });

  return getConsultationDetails(actor, consultationId);
}

async function getConsultationHistory(actor, consultationId) {
  const consultation = await getConsultationDetails(actor, consultationId);
  const { rows } = await db.query(
    `SELECT v.version, v.snapshot, v.revision_reason, v.changed_by, u.full_name AS changed_by_name, v.created_at
       FROM consultation_versions v
       LEFT JOIN users u ON u.user_id = v.changed_by
      WHERE v.consultation_id = $1
      ORDER BY v.version`,
    [consultationId]
  );

  const current = clinicalData(
    {
      ...consultation,
      symptoms: symptomsToText(consultation.symptoms),
      updated_by: consultation.updated_by?.user_id ?? null,
    },
    consultation.vitals
  );

  return {
    consultation_id: consultation.consultation_id,
    current_version: consultation.version,
    versions: buildVersionHistory({
      currentVersion: consultation.version,
      currentData: current,
      createdBy: consultation.created_by,
      createdAt: consultation.created_at,
      versionRows: rows,
    }),
  };
}

module.exports = {
  listConsultations,
  getConsultationDetails,
  createConsultation,
  updateConsultation,
  completeConsultation,
  getConsultationHistory,
  /** Used by the prescription service. */
  lockForWrite,
};
