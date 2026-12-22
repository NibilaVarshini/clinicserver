'use strict';

/**
 * patient_vitals: written by the nurse against a checked-in appointment
 * (consultation_id NULL) and by the doctor with the consultation. When the
 * doctor starts the consultation, the nurse's row is linked to it, so there is
 * still one row per consultation.
 *
 * Kept apart from consultation.service and appointment.service, which both
 * use it (consultation.service already requires appointment.service).
 */

const { CONSULTATION_STATUS } = require('../config/consultation-status');

const VITAL_FIELDS = Object.freeze(['blood_pressure', 'pulse_rate', 'temperature', 'weight', 'height', 'pain_level']);

const blankToNull = (v) => (v === '' ? null : v);

/** The vital fields present in `vitals`, blanks as NULL. */
function vitalValues(vitals) {
  if (!vitals) return {};
  return Object.fromEntries(
    VITAL_FIELDS.filter((f) => vitals[f] !== undefined).map((f) => [f, blankToNull(vitals[f])])
  );
}

/**
 * Updates row `vitalId` with `values`, or inserts a row with `insertCols` plus
 * `values` when vitalId is null. Always stamps recorded_by and recorded_at.
 */
async function writeRow(client, vitalId, values, insertCols, recordedBy) {
  const keys = Object.keys(values);
  if (vitalId) {
    const sets = keys.map((k, i) => `${k} = $${i + 1}`);
    await client.query(
      `UPDATE patient_vitals
          SET ${[...sets, `recorded_by = $${keys.length + 1}`].join(', ')}, recorded_at = NOW()
        WHERE vital_id = $${keys.length + 2}`,
      [...keys.map((k) => values[k]), recordedBy, vitalId]
    );
    return;
  }
  const cols = { ...insertCols, ...values, recorded_by: recordedBy };
  const names = Object.keys(cols);
  await client.query(
    `INSERT INTO patient_vitals (${names.join(', ')}, recorded_at)
     VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}, NOW())`,
    names.map((n) => cols[n])
  );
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
 * row (the nurse's, once linked) is updated with the fields sent (others
 * kept), otherwise one is inserted.
 */
async function saveVitals(client, consultationId, patientId, vitals, { appointmentId = null, recordedBy = null } = {}) {
  const values = vitalValues(vitals);
  if (!Object.keys(values).length) return;
  const existing = await latestVitals(client, consultationId);
  await writeRow(
    client,
    existing ? existing.vital_id : null,
    values,
    { consultation_id: consultationId, patient_id: patientId, appointment_id: appointmentId },
    recordedBy
  );
}

/**
 * Vitals recorded before the consultation: one row per appointment with
 * consultation_id NULL, updated with the fields sent or inserted.
 */
async function saveAppointmentVitals(client, appointment, vitals, recordedBy) {
  const values = vitalValues(vitals);
  if (!Object.keys(values).length) return;
  const { rows } = await client.query(
    `SELECT vital_id FROM patient_vitals
      WHERE appointment_id = $1 AND consultation_id IS NULL
      ORDER BY recorded_at DESC, vital_id DESC LIMIT 1`,
    [appointment.appointment_id]
  );
  await writeRow(
    client,
    rows[0] ? rows[0].vital_id : null,
    values,
    { appointment_id: appointment.appointment_id, patient_id: appointment.patient_id },
    recordedBy
  );
}

/** When the doctor starts the consultation, the nurse's vitals become the consultation's. */
async function linkToConsultation(client, appointmentId, consultationId) {
  await client.query(
    'UPDATE patient_vitals SET consultation_id = $1 WHERE appointment_id = $2 AND consultation_id IS NULL',
    [consultationId, appointmentId]
  );
}

/** Latest vitals for an appointment, linked to a consultation or not; null if none. */
async function appointmentVitals(client, appointmentId) {
  const { rows } = await client.query(
    `SELECT ${VITAL_FIELDS.map((f) => `v.${f}`).join(', ')}, v.recorded_at, u.full_name AS recorded_by_name
       FROM patient_vitals v
       LEFT JOIN users u ON u.user_id = v.recorded_by
      WHERE v.appointment_id = $1
      ORDER BY v.recorded_at DESC, v.vital_id DESC
      LIMIT 1`,
    [appointmentId]
  );
  return rows[0] || null;
}

/**
 * The patient's newest vitals, whoever recorded them (the nurse after
 * check-in or the doctor with the consultation); null if none. With
 * `completedOnly`, only vitals of completed consultations (what a patient may see).
 */
async function patientLatestVitals(client, patientId, { completedOnly = false } = {}) {
  const params = [patientId];
  let completed = '';
  if (completedOnly) {
    params.push(CONSULTATION_STATUS.COMPLETED);
    completed = 'AND c.status = $2';
  }
  const { rows } = await client.query(
    `SELECT ${VITAL_FIELDS.map((f) => `v.${f}`).join(', ')}, v.recorded_at, v.appointment_id, v.consultation_id,
            u.full_name AS recorded_by_name
       FROM patient_vitals v
       LEFT JOIN users u ON u.user_id = v.recorded_by
       LEFT JOIN consultations c ON c.consultation_id = v.consultation_id
      WHERE v.patient_id = $1 ${completed}
      ORDER BY v.recorded_at DESC, v.vital_id DESC
      LIMIT 1`,
    params
  );
  return rows[0] || null;
}

module.exports = {
  VITAL_FIELDS,
  blankToNull,
  latestVitals,
  saveVitals,
  saveAppointmentVitals,
  linkToConsultation,
  appointmentVitals,
  patientLatestVitals,
};
