'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const auditService = require('./audit.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { clinicNow } = require('../utils/date-time.util');

const CLOSING_COLUMNS = `
  c.closing_id, c.closing_date, c.opening_cash, c.cash_collected, c.cash_refunded, c.upi_total, c.expected_cash,
  c.counted_cash, c.notes, c.closed_by, u.full_name AS closed_by_name, c.closed_at`;

const MONEY_FIELDS = ['opening_cash', 'cash_collected', 'cash_refunded', 'upi_total', 'expected_cash', 'counted_cash'];
const round2 = (n) => Math.round(Number(n) * 100) / 100;

function toClosing(row) {
  const out = { ...row, closed: true };
  MONEY_FIELDS.forEach((f) => {
    out[f] = Number(row[f]);
  });
  out.difference = round2(out.counted_cash - out.expected_cash);
  return out;
}

/** Live totals for a clinic day that is not closed yet. */
async function liveTotals(client, date) {
  const opening = await client.query(
    'SELECT counted_cash FROM cash_closings WHERE closing_date < $1 ORDER BY closing_date DESC LIMIT 1',
    [date]
  );
  const collected = await client.query(
    `SELECT COALESCE(SUM(total) FILTER (WHERE mode = 'Cash'), 0) AS cash,
            COALESCE(SUM(total) FILTER (WHERE mode = 'UPI'), 0) AS upi
       FROM payments WHERE collected_on = $1`,
    [date]
  );
  const refunded = await client.query(
    `SELECT COALESCE(SUM(amount), 0) AS cash FROM refunds WHERE refund_date = $1 AND mode = 'Cash'`,
    [date]
  );
  const openingCash = Number(opening.rows[0]?.counted_cash || 0);
  const cashCollected = Number(collected.rows[0].cash);
  const cashRefunded = Number(refunded.rows[0].cash);
  return {
    opening_cash: openingCash,
    cash_collected: cashCollected,
    cash_refunded: cashRefunded,
    upi_total: Number(collected.rows[0].upi),
    expected_cash: round2(openingCash + cashCollected - cashRefunded),
  };
}

async function findClosing(client, date) {
  const { rows } = await client.query(
    `SELECT ${CLOSING_COLUMNS} FROM cash_closings c LEFT JOIN users u ON u.user_id = c.closed_by WHERE c.closing_date = $1`,
    [date]
  );
  return rows[0] ? toClosing(rows[0]) : null;
}

/** Today's closing: the saved one when closed, otherwise the live totals so far. */
async function getToday() {
  const date = clinicNow().date;
  const closed = await findClosing(db, date);
  if (closed) return closed;
  return {
    closing_date: date,
    ...(await liveTotals(db, date)),
    counted_cash: null,
    difference: null,
    notes: '',
    closed: false,
    closed_at: null,
    closed_by_name: null,
  };
}

/** Closes today with the counted cash. A day can be closed once. */
async function closeToday(userId, body) {
  const date = clinicNow().date;
  return db.withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`cash-closing:${date}`]);
    if (await findClosing(client, date)) throw AppError.conflict('Today has already been closed');
    const totals = await liveTotals(client, date);
    await client.query(
      `INSERT INTO cash_closings
         (closing_date, opening_cash, cash_collected, cash_refunded, upi_total, expected_cash, counted_cash, notes, closed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        date,
        totals.opening_cash,
        totals.cash_collected,
        totals.cash_refunded,
        totals.upi_total,
        totals.expected_cash,
        body.counted_cash,
        body.notes || null,
        userId,
      ]
    );
    const saved = await findClosing(client, date);
    await auditService.log(
      {
        type: 'cash',
        label: `Closed cash for ${date}: counted ₹${saved.counted_cash}, expected ₹${saved.expected_cash}`,
        entityType: 'cash_closing',
        entityId: saved.closing_id,
        userId,
      },
      client
    );
    return saved;
  });
}

/** Closed days, newest first. */
async function listClosings({ page, limit }) {
  const count = await db.query('SELECT COUNT(*)::int AS total FROM cash_closings');
  const { rows } = await db.query(
    `SELECT ${CLOSING_COLUMNS} FROM cash_closings c LEFT JOIN users u ON u.user_id = c.closed_by
      ORDER BY c.closing_date DESC LIMIT $1 OFFSET $2`,
    [limit, toOffset(page, limit)]
  );
  return { closings: rows.map(toClosing), pagination: buildPagination(page, limit, count.rows[0].total) };
}

module.exports = { getToday, closeToday, listClosings };
