'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const userService = require('./user.service');
const { REPAIR_EXPENSE_EDITABLE } = require('../config/asset-expense');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow, addDays } = require('../utils/date-time.util');

const EXPENSE_COLUMNS = `
  e.expense_id, e.title, e.category, e.amount, e.is_recurring, e.expense_date, e.payment_mode,
  e.asset_id, e.has_bill, e.note, e.created_at, e.updated_at`;

const blankToNull = (v) => (v === '' ? null : v);

/** NUMERIC -> number. DATE columns already arrive as 'YYYY-MM-DD' strings (see config/db.js). */
const toExpense = (row) => ({ ...row, amount: Number(row.amount) });

/** First day of the current clinic month and of the next one. */
function clinicMonthRange() {
  const start = `${clinicNow().date.slice(0, 7)}-01`;
  // Day 1 + 31 days always lands in the next month.
  const next = `${addDays(start, 31).slice(0, 7)}-01`;
  return [start, next];
}

/** Statistics over all expenses, whatever the page or filters. */
async function getStats() {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
            COALESCE(SUM(amount) FILTER (WHERE expense_date >= $1 AND expense_date < $2), 0) AS month_total,
            COUNT(*) FILTER (WHERE is_recurring)::int AS recurring,
            COUNT(*) FILTER (WHERE NOT is_recurring)::int AS one_time
       FROM expenses`,
    clinicMonthRange()
  );
  return { ...rows[0], month_total: Number(rows[0].month_total) };
}

async function listExpenses(query) {
  const { page, limit, from_date, to_date, category, payment_mode, is_recurring, asset_id, search } = query;
  const q = conditionBuilder();
  if (from_date) q.add('e.expense_date >= ?', from_date);
  if (to_date) q.add('e.expense_date <= ?', to_date);
  if (category) q.add('e.category = ?', category);
  if (payment_mode) q.add('e.payment_mode = ?', payment_mode);
  if (typeof is_recurring === 'boolean') q.add('e.is_recurring = ?', is_recurring);
  if (asset_id) q.add('e.asset_id = ?', asset_id);
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(e.title ILIKE ? OR e.note ILIKE ?)', term, term);
  }

  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM expenses e ${q.where()}`, q.params);
  const { rows } = await db.query(
    `SELECT ${EXPENSE_COLUMNS} FROM expenses e ${q.where()}
      ORDER BY e.expense_date DESC, e.expense_id DESC
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return {
    expenses: rows.map(toExpense),
    stats: await getStats(),
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

/** One expense with the asset it belongs to (or null). */
async function getExpense(expenseId) {
  const { rows } = await db.query(
    `SELECT ${EXPENSE_COLUMNS}, a.name AS asset_name
       FROM expenses e LEFT JOIN assets a ON a.asset_id = e.asset_id
      WHERE e.expense_id = $1`,
    [expenseId]
  );
  if (!rows[0]) throw AppError.notFound('Expense not found');
  const { asset_name: assetName, ...expense } = rows[0];
  return {
    ...toExpense(expense),
    asset: expense.asset_id ? { asset_id: expense.asset_id, name: assetName } : null,
  };
}

async function assertAssetExists(client, assetId) {
  if (!assetId) return;
  const { rowCount } = await client.query('SELECT 1 FROM assets WHERE asset_id = $1', [assetId]);
  if (!rowCount) throw AppError.validation([{ field: 'asset_id', message: 'Asset not found', location: 'body' }]);
}

/** Inserts an expense with the given client, so a repair can create it in its own transaction. */
async function insertExpense(client, userId, data) {
  const { rows } = await client.query(
    `INSERT INTO expenses AS e
       (title, category, amount, is_recurring, expense_date, payment_mode, asset_id, has_bill, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${EXPENSE_COLUMNS}`,
    [
      data.title,
      data.category,
      data.amount,
      data.is_recurring,
      data.expense_date || clinicNow().date,
      data.payment_mode,
      data.asset_id ?? null,
      data.has_bill,
      blankToNull(data.note ?? null),
      userId,
    ]
  );
  return toExpense(rows[0]);
}

async function createExpense(userId, body) {
  await assertAssetExists(db, body.asset_id);
  return insertExpense(db, userId, body);
}

/** Locks the expense (404 if missing) and tells whether a repair created it. */
async function lockExpense(client, expenseId) {
  const { rowCount } = await client.query('SELECT 1 FROM expenses WHERE expense_id = $1 FOR UPDATE', [expenseId]);
  if (!rowCount) throw AppError.notFound('Expense not found');
  const repair = await client.query('SELECT 1 FROM asset_repairs WHERE expense_id = $1', [expenseId]);
  return { fromRepair: repair.rowCount > 0 };
}

const UPDATABLE = [
  'title',
  'category',
  'amount',
  'is_recurring',
  'expense_date',
  'payment_mode',
  'asset_id',
  'has_bill',
  'note',
];

/** Partial update. An expense created from a repair must keep matching the repair log. */
async function updateExpense(expenseId, body) {
  return db.withTransaction(async (client) => {
    const { fromRepair } = await lockExpense(client, expenseId);
    const fields = UPDATABLE.filter((f) => body[f] !== undefined);

    const rejected = fromRepair ? fields.filter((f) => !REPAIR_EXPENSE_EDITABLE.includes(f)) : [];
    if (rejected.length) {
      throw AppError.conflict(
        `This expense was created from an asset repair; only ${REPAIR_EXPENSE_EDITABLE.join(', ')} can be changed`,
        rejected.map((field) => ({ field, message: `${field} cannot be changed on a repair expense` }))
      );
    }
    await assertAssetExists(client, body.asset_id);

    const { rows } = await client.query(
      `UPDATE expenses e SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(', ')}, updated_at = NOW()
        WHERE e.expense_id = $${fields.length + 1}
        RETURNING ${EXPENSE_COLUMNS}`,
      [...fields.map((f) => blankToNull(body[f])), expenseId]
    );
    return toExpense(rows[0]);
  });
}

async function deleteExpense(expenseId) {
  await db.withTransaction(async (client) => {
    const { fromRepair } = await lockExpense(client, expenseId);
    if (fromRepair) {
      throw AppError.conflict('This expense was created from an asset repair and cannot be deleted');
    }
    await client.query('DELETE FROM expenses WHERE expense_id = $1', [expenseId]);
  });
}

module.exports = { listExpenses, getExpense, insertExpense, createExpense, updateExpense, deleteExpense };
