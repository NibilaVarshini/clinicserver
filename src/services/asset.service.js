'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const userService = require('./user.service');
const expenseService = require('./expense.service');
const { ASSET_STATUS, REPAIR_EXPENSE_CATEGORY, MAINTENANCE_DUE_DAYS } = require('../config/asset-expense');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow, addDays, daysBetween } = require('../utils/date-time.util');

const ASSET_COLUMNS = `
  a.asset_id, a.name, a.category, a.quantity, a.location, a.purchase_date, a.cost, a.status, a.warranty_until,
  a.maintenance_interval_days, a.next_maintenance_date, a.linked_equipment_id, a.notes, a.created_at, a.updated_at`;

const SORTS = {
  name: 'LOWER(a.name) ASC, a.asset_id ASC',
  newest: 'a.created_at DESC, a.asset_id DESC',
  next_maintenance: 'a.next_maintenance_date ASC NULLS LAST, a.asset_id ASC',
};

/** expenses.title is VARCHAR(150): a long asset name plus the "Repair · " prefix would not fit. */
const EXPENSE_TITLE_MAX = 150;

const blankToNull = (v) => (v === '' ? null : v);

/** Adds the computed maintenance fields. DATE columns already arrive as 'YYYY-MM-DD' strings (see config/db.js). */
function toAsset({ created_at, updated_at, ...row }) {
  const days = row.next_maintenance_date ? daysBetween(clinicNow().date, row.next_maintenance_date) : null;
  return {
    ...row,
    cost: Number(row.cost),
    days_to_maintenance: days,
    maintenance_due_soon: days !== null && days >= 0 && days <= MAINTENANCE_DUE_DAYS,
    created_at,
    updated_at,
  };
}

const toRepair = (row) => ({ ...row, cost: Number(row.cost) });

/** [today, last day that counts as "due soon"], in clinic dates. */
function dueWindow() {
  const today = clinicNow().date;
  return [today, addDays(today, MAINTENANCE_DUE_DAYS)];
}

/** Statistics over all assets, whatever the page or filters. */
async function getStats() {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = $1)::int AS active,
            COUNT(*) FILTER (WHERE status NOT IN ($1, $2))::int AS needs_repair,
            COUNT(*) FILTER (WHERE next_maintenance_date BETWEEN $3 AND $4)::int AS maintenance_due_this_week
       FROM assets`,
    [ASSET_STATUS.ACTIVE, ASSET_STATUS.RETIRED, ...dueWindow()]
  );
  return rows[0];
}

async function listAssets({ page, limit, search, category, status, maintenance_due, sort }) {
  const q = conditionBuilder();
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(a.name ILIKE ? OR a.category ILIKE ? OR a.location ILIKE ?)', term, term, term);
  }
  if (category) q.add('a.category = ?', category);
  if (status) q.add('a.status = ?', status);
  if (maintenance_due) q.add('a.next_maintenance_date BETWEEN ? AND ?', ...dueWindow());

  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM assets a ${q.where()}`, q.params);
  const { rows } = await db.query(
    `SELECT ${ASSET_COLUMNS} FROM assets a ${q.where()}
      ORDER BY ${SORTS[sort] || SORTS.name}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return {
    assets: rows.map(toAsset),
    stats: await getStats(),
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

async function getAsset(assetId, client = db, { forUpdate = false } = {}) {
  const { rows } = await client.query(
    `SELECT ${ASSET_COLUMNS} FROM assets a WHERE a.asset_id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [assetId]
  );
  if (!rows[0]) throw AppError.notFound('Asset not found');
  return toAsset(rows[0]);
}

/** The asset with its repair log and every expense linked to it, newest first. */
async function getAssetDetails(assetId) {
  const asset = await getAsset(assetId);
  const repairs = await db.query(
    `SELECT repair_id, repair_date, cost, vendor, note, expense_id
       FROM asset_repairs WHERE asset_id = $1
      ORDER BY repair_date DESC, repair_id DESC`,
    [assetId]
  );
  const expenses = await db.query(
    `SELECT expense_id, title, category, amount, expense_date, payment_mode
       FROM expenses WHERE asset_id = $1
      ORDER BY expense_date DESC, expense_id DESC`,
    [assetId]
  );
  return {
    ...asset,
    repairs: repairs.rows.map(toRepair),
    linked_expenses: expenses.rows.map((e) => ({ ...e, amount: Number(e.amount) })),
  };
}

/**
 * warranty_until and next_maintenance_date may not be before purchase_date.
 * `asset` holds the resulting values and `body` what the client sent: the
 * error names a field the client sent, so the app can show it on that input.
 * @throws 422
 */
function assertDateOrder(asset, body) {
  if (!asset.purchase_date) return;
  const errors = [];
  for (const field of ['warranty_until', 'next_maintenance_date']) {
    if (!asset[field] || asset[field] >= asset.purchase_date) continue;
    if (body[field]) {
      errors.push({ field, message: `${field} cannot be before purchase_date`, location: 'body' });
    } else if (body.purchase_date) {
      errors.push({ field: 'purchase_date', message: `purchase_date cannot be after ${field}`, location: 'body' });
    }
  }
  if (errors.length) throw AppError.validation(errors);
}

const EDITABLE = [
  'name',
  'category',
  'quantity',
  'location',
  'purchase_date',
  'cost',
  'status',
  'warranty_until',
  'maintenance_interval_days',
  'next_maintenance_date',
  'linked_equipment_id',
  'notes',
];

async function createAsset(userId, body) {
  assertDateOrder(body, body);
  const data = {
    ...body,
    next_maintenance_date:
      body.next_maintenance_date || addDays(body.purchase_date || clinicNow().date, body.maintenance_interval_days),
  };
  const { rows } = await db.query(
    `INSERT INTO assets AS a (${EDITABLE.join(', ')}, created_by)
     VALUES (${EDITABLE.map((_, i) => `$${i + 1}`).join(', ')}, $${EDITABLE.length + 1})
     RETURNING ${ASSET_COLUMNS}`,
    [...EDITABLE.map((f) => blankToNull(data[f] ?? null)), userId]
  );
  return toAsset(rows[0]);
}

/** Writes the EDITABLE fields present in `changes`; returns the updated asset. */
async function applyChanges(client, assetId, changes) {
  const fields = EDITABLE.filter((f) => changes[f] !== undefined);
  const { rows } = await client.query(
    `UPDATE assets a SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(', ')}, updated_at = NOW()
      WHERE a.asset_id = $${fields.length + 1}
      RETURNING ${ASSET_COLUMNS}`,
    [...fields.map((f) => blankToNull(changes[f])), assetId]
  );
  return toAsset(rows[0]);
}

/** Partial update. Changing the interval does not move next_maintenance_date. */
async function updateAsset(assetId, body) {
  return db.withTransaction(async (client) => {
    const current = await getAsset(assetId, client, { forUpdate: true });
    assertDateOrder({ ...current, ...body }, body);
    return applyChanges(client, assetId, body);
  });
}

/** Schedules the next maintenance one interval after `date` (default: today). */
async function markMaintenanceDone(assetId, { date }) {
  return db.withTransaction(async (client) => {
    const asset = await getAsset(assetId, client, { forUpdate: true });
    return applyChanges(client, assetId, {
      next_maintenance_date: addDays(date || clinicNow().date, asset.maintenance_interval_days),
    });
  });
}

/**
 * Logs a repair and creates its expense in one transaction: both are saved or
 * neither is. A zero-cost repair has no expense, because expenses must be > 0.
 */
async function logRepair(userId, assetId, body) {
  const repairDate = body.repair_date || clinicNow().date;

  return db.withTransaction(async (client) => {
    let asset = await getAsset(assetId, client, { forUpdate: true });

    let expense = null;
    if (body.cost > 0) {
      expense = await expenseService.insertExpense(client, userId, {
        title: Array.from(`Repair · ${asset.name}`).slice(0, EXPENSE_TITLE_MAX).join(''),
        category: REPAIR_EXPENSE_CATEGORY,
        amount: body.cost,
        is_recurring: false,
        expense_date: repairDate,
        payment_mode: body.payment_mode,
        asset_id: asset.asset_id,
        has_bill: body.has_bill,
        note: body.vendor ? `Auto from repair · ${body.vendor}` : 'Auto from repair',
      });
    }

    const { rows } = await client.query(
      `INSERT INTO asset_repairs (asset_id, repair_date, cost, vendor, note, expense_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING repair_id, repair_date, cost, vendor, note, expense_id`,
      [
        asset.asset_id,
        repairDate,
        body.cost,
        blankToNull(body.vendor ?? null),
        blankToNull(body.note ?? null),
        expense ? expense.expense_id : null,
        userId,
      ]
    );

    if (body.mark_active && asset.status !== ASSET_STATUS.RETIRED) {
      asset = await applyChanges(client, assetId, { status: ASSET_STATUS.ACTIVE });
    }
    return { asset, repair: toRepair(rows[0]), expense };
  });
}

module.exports = {
  listAssets,
  getAssetDetails,
  createAsset,
  updateAsset,
  markMaintenanceDone,
  logRepair,
};
