'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const auditService = require('./audit.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');

const CHARGE_COLUMNS = `
  c.charge_id, c.patient_id, pp.patient_code, pu.full_name AS patient_name, pu.phone AS patient_phone,
  c.doctor_id, du.full_name AS doctor_name, c.treatment, c.amount, c.status, c.note, c.payment_id,
  c.created_by, cu.full_name AS created_by_name, c.created_at, c.updated_at, c.paid_at, c.appointment_id,
  rx.prescription_id, COALESCE(rx.item_count, 0) AS prescription_item_count,
  COALESCE(rx.estimate, 0) AS prescription_estimate`;

const CHARGE_FROM = `
  FROM patient_charges c
  JOIN patient_profiles pp ON pp.patient_id = c.patient_id
  JOIN users pu ON pu.user_id = pp.user_id
  LEFT JOIN doctor_profiles dp ON dp.doctor_id = c.doctor_id
  LEFT JOIN users du ON du.user_id = dp.user_id
  LEFT JOIN users cu ON cu.user_id = c.created_by
  LEFT JOIN LATERAL (
    -- The prescription to bill with this request: the one written at its
    -- visit, else the patient's latest one written since it was raised.
    SELECT p.prescription_id,
           (SELECT COUNT(*)::int FROM prescription_items i WHERE i.prescription_id = p.prescription_id) AS item_count,
           (SELECT COALESCE(SUM(m.price), 0)
              FROM prescription_items i LEFT JOIN medicines m ON m.medicine_id = i.medicine_id
             WHERE i.prescription_id = p.prescription_id) AS estimate
      FROM prescriptions p
      JOIN consultations pc ON pc.consultation_id = p.consultation_id
     WHERE p.patient_id = c.patient_id
       AND ((c.appointment_id IS NOT NULL AND pc.appointment_id = c.appointment_id)
            OR p.prescribed_date >= c.created_at::date)
     ORDER BY (c.appointment_id IS NOT NULL AND pc.appointment_id = c.appointment_id) DESC,
              p.prescribed_date DESC, p.prescription_id DESC
     LIMIT 1
  ) rx ON TRUE`;

const blankToNull = (v) => (v === '' ? null : v);

/** NUMERIC -> number. */
const toCharge = (row) => ({
  ...row,
  amount: Number(row.amount),
  prescription_estimate: Number(row.prescription_estimate || 0),
});

async function listCharges(query) {
  const { page, limit, patient_id, doctor_id, status } = query;
  const q = conditionBuilder();
  if (patient_id) q.add('c.patient_id = ?', patient_id);
  if (doctor_id) q.add('c.doctor_id = ?', doctor_id);
  if (status) q.add('c.status = ?', status);

  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM patient_charges c ${q.where()}`, q.params);

  // Stats: pending dues, for the patient when one is given, otherwise for the clinic.
  const statsParams = patient_id ? [patient_id] : [];
  const statsResult = await db.query(
    `SELECT COUNT(*) FILTER (WHERE status = 'Pending')::int AS pending_count,
            COALESCE(SUM(amount) FILTER (WHERE status = 'Pending'), 0) AS pending_total
       FROM patient_charges ${patient_id ? 'WHERE patient_id = $1' : ''}`,
    statsParams
  );

  const { rows } = await db.query(
    `SELECT ${CHARGE_COLUMNS} ${CHARGE_FROM} ${q.where()}
      ORDER BY c.created_at DESC, c.charge_id DESC
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  const stats = statsResult.rows[0];
  return {
    charges: rows.map(toCharge),
    stats: { pending_count: stats.pending_count, pending_total: Number(stats.pending_total) },
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

async function getCharge(chargeId, client = db) {
  const { rows } = await client.query(`SELECT ${CHARGE_COLUMNS} ${CHARGE_FROM} WHERE c.charge_id = $1`, [chargeId]);
  if (!rows[0]) throw AppError.notFound('Payment request not found');
  return toCharge(rows[0]);
}

async function assertExists(client, table, column, value, field, message) {
  if (!value) return;
  const { rowCount } = await client.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [value]);
  if (!rowCount) throw AppError.validation([{ field, message, location: 'body' }]);
}

/**
 * Creates a pending payment request. A doctor who sends no doctor_id is
 * recorded as the doctor for it.
 * @param {{ userId: number, doctorId: number|null }} actor
 */
async function createCharge(actor, body) {
  return db.withTransaction(async (client) => {
    const doctorId = body.doctor_id ?? actor.doctorId ?? null;
    await assertExists(client, 'patient_profiles', 'patient_id', body.patient_id, 'patient_id', 'Patient not found');
    await assertExists(client, 'doctor_profiles', 'doctor_id', doctorId, 'doctor_id', 'Doctor not found');
    const appointmentId = body.appointment_id ?? null;
    if (appointmentId) {
      const appt = await client.query('SELECT patient_id FROM appointments WHERE appointment_id = $1', [appointmentId]);
      const invalid = (message) => AppError.validation([{ field: 'appointment_id', message, location: 'body' }]);
      if (!appt.rows[0]) throw invalid('Appointment not found');
      if (String(appt.rows[0].patient_id) !== String(body.patient_id)) {
        throw invalid('This appointment belongs to another patient');
      }
    }

    const { rows } = await client.query(
      `INSERT INTO patient_charges (patient_id, doctor_id, treatment, amount, note, created_by, appointment_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING charge_id`,
      [body.patient_id, doctorId, body.treatment, body.amount, blankToNull(body.note ?? null), actor.userId, appointmentId]
    );
    const charge = await getCharge(rows[0].charge_id, client);
    await auditService.log(
      {
        type: 'charge',
        label: `Payment request ₹${charge.amount} · ${charge.patient_name} · ${charge.treatment}`,
        entityType: 'patient_charge',
        entityId: charge.charge_id,
        userId: actor.userId,
      },
      client
    );
    return charge;
  });
}

/** Cancels a pending request (Admin). A paid one cannot be cancelled. */
async function cancelCharge(userId, chargeId) {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT status FROM patient_charges WHERE charge_id = $1 FOR UPDATE', [chargeId]);
    if (!rows[0]) throw AppError.notFound('Payment request not found');
    if (rows[0].status !== 'Pending') {
      throw AppError.conflict(`Only a pending payment request can be cancelled (this one is ${rows[0].status})`);
    }
    await client.query(`UPDATE patient_charges SET status = 'Cancelled', updated_at = NOW() WHERE charge_id = $1`, [
      chargeId,
    ]);
    const charge = await getCharge(chargeId, client);
    await auditService.log(
      {
        type: 'charge',
        label: `Cancelled payment request ₹${charge.amount} · ${charge.patient_name}`,
        entityType: 'patient_charge',
        entityId: charge.charge_id,
        userId,
      },
      client
    );
    return charge;
  });
}

module.exports = { listCharges, getCharge, createCharge, cancelCharge };
