'use strict';

const db = require('../config/db');
const auditService = require('./audit.service');
const { clinicNow } = require('../utils/date-time.util');

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** The last `count` clinic months, oldest first, as 'YYYY-MM'. */
function lastMonths(count) {
  const [year, month] = clinicNow().date.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const index = year * 12 + (month - 1) - (count - 1 - i);
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

/** month -> sum, for one table's amount column grouped by one of its date columns. */
async function sumsByMonth(table, amountColumn, dateColumn, since) {
  const { rows } = await db.query(
    `SELECT to_char(${dateColumn}, 'YYYY-MM') AS month, COALESCE(SUM(${amountColumn}), 0) AS total
       FROM ${table} WHERE ${dateColumn} >= $1 GROUP BY 1`,
    [since]
  );
  return Object.fromEntries(rows.map((r) => [r.month, Number(r.total)]));
}

/**
 * Income per clinic month: payments − refunds + other income, next to the
 * month's expenses. Months with nothing recorded are 0.
 */
async function getIncomeReport({ months = 6 }) {
  const list = lastMonths(months);
  const since = `${list[0]}-01`;
  const [payments, refunds, other, expenses] = await Promise.all([
    sumsByMonth('payments', 'total', 'collected_on', since),
    sumsByMonth('refunds', 'amount', 'refund_date', since),
    sumsByMonth('other_income', 'amount', 'income_date', since),
    sumsByMonth('expenses', 'amount', 'expense_date', since),
  ]);
  return {
    months: list.map((month) => {
      const p = payments[month] || 0;
      const r = refunds[month] || 0;
      const o = other[month] || 0;
      return {
        month,
        label: MONTH_LABELS[Number(month.slice(5)) - 1],
        income: round2(p - r + o),
        expenses: expenses[month] || 0,
        payments: p,
        refunds: r,
        other_income: o,
      };
    }),
  };
}

/** Adds an income entry that is not a patient payment. */
async function addIncome(userId, body) {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO other_income (label, amount, income_date, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING income_id, label, amount, income_date, created_at`,
      [body.label, body.amount, body.income_date || clinicNow().date, userId]
    );
    const row = { ...rows[0], amount: Number(rows[0].amount) };
    await auditService.log(
      { type: 'income', label: `Manual income · ${row.label} · ₹${row.amount}`, entityType: 'other_income', entityId: row.income_id, userId },
      client
    );
    return row;
  });
}

module.exports = { getIncomeReport, addIncome };
