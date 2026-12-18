'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const auditService = require('./audit.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow } = require('../utils/date-time.util');

const REFUND_COLUMNS = `
  r.refund_id, r.payment_id, p.bill_no, r.patient_name, r.amount, r.mode, r.reason, r.refund_date,
  r.recorded_by, u.full_name AS recorded_by_name, r.created_at`;

const REFUND_FROM = `
  FROM refunds r
  LEFT JOIN payments p ON p.payment_id = r.payment_id
  LEFT JOIN users u ON u.user_id = r.recorded_by`;

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const toRefund = (row) => ({ ...row, amount: Number(row.amount) });

async function listRefunds(query) {
  const { page, limit, from_date, to_date, payment_id } = query;
  const q = conditionBuilder();
  if (from_date) q.add('r.refund_date >= ?', from_date);
  if (to_date) q.add('r.refund_date <= ?', to_date);
  if (payment_id) q.add('r.payment_id = ?', payment_id);

  const totals = await db.query(
    `SELECT COUNT(*)::int AS count, COALESCE(SUM(r.amount), 0) AS total FROM refunds r ${q.where()}`,
    q.params
  );
  const { rows } = await db.query(
    `SELECT ${REFUND_COLUMNS} ${REFUND_FROM} ${q.where()}
      ORDER BY r.created_at DESC, r.refund_id DESC
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  const t = totals.rows[0];
  return {
    refunds: rows.map(toRefund),
    totals: { count: t.count, total: Number(t.total) },
    pagination: buildPagination(page, limit, t.count),
  };
}

/**
 * Records a refund. Against a payment, the refunds together may not exceed
 * what was collected; the patient name and mode then come from the payment.
 */
async function createRefund(userId, body) {
  return db.withTransaction(async (client) => {
    let patientName = body.patient_name;
    let mode = body.mode || 'Cash';

    if (body.payment_id) {
      const { rows } = await client.query(
        'SELECT patient_name, total, mode FROM payments WHERE payment_id = $1 FOR UPDATE',
        [body.payment_id]
      );
      if (!rows[0]) throw AppError.validation([{ field: 'payment_id', message: 'Payment not found', location: 'body' }]);
      const refunded = await client.query('SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE payment_id = $1', [
        body.payment_id,
      ]);
      const remaining = round2(Number(rows[0].total) - Number(refunded.rows[0].total));
      if (body.amount > remaining) {
        throw AppError.validation([
          {
            field: 'amount',
            message: remaining > 0 ? `At most ₹${remaining} can still be refunded on this payment` : 'This payment is already fully refunded',
            location: 'body',
          },
        ]);
      }
      patientName = rows[0].patient_name;
      mode = body.mode || rows[0].mode;
    }

    const { rows } = await client.query(
      `INSERT INTO refunds (payment_id, patient_name, amount, mode, reason, refund_date, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING refund_id`,
      [body.payment_id || null, patientName, body.amount, mode, body.reason, clinicNow().date, userId]
    );
    const refundId = rows[0].refund_id;
    await auditService.log(
      { type: 'refund', label: `Refund ₹${body.amount} · ${patientName}`, entityType: 'refund', entityId: refundId, userId },
      client
    );
    const saved = await client.query(`SELECT ${REFUND_COLUMNS} ${REFUND_FROM} WHERE r.refund_id = $1`, [refundId]);
    return toRefund(saved.rows[0]);
  });
}

module.exports = { listRefunds, createRefund };
