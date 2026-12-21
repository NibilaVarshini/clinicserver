'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');

const MEDICINE_COLUMNS = `
  m.medicine_id, m.medicine_name, m.medicine_type, m.category, m.description, m.price,
  COALESCE(m.is_active, TRUE) AS is_active, m.created_at, m.updated_at`;

/** '' -> null, so optional text fields are stored as NULL rather than empty strings. */
const blankToNull = (v) => (v === '' ? null : v);

async function listMedicines(actor, { page, limit, search, medicine_type, category, include_inactive }) {
  const q = conditionBuilder();
  // Inactive medicines are hidden from prescribing; only an Admin can list them.
  if (!(include_inactive && actor.role === ROLES.ADMIN)) q.add('m.is_active IS NOT FALSE');
  if (search) q.add('m.medicine_name ILIKE ?', `%${search.replace(/[\\%_]/g, '\\$&')}%`);
  if (medicine_type) q.add('LOWER(m.medicine_type) = LOWER(?)', medicine_type);
  if (category) q.add('LOWER(m.category) = LOWER(?)', category);

  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM medicines m ${q.where()}`, q.params);
  const { rows } = await db.query(
    `SELECT ${MEDICINE_COLUMNS} FROM medicines m ${q.where()}
      ORDER BY LOWER(m.medicine_name), m.medicine_id
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return { medicines: rows, pagination: buildPagination(page, limit, countResult.rows[0].total) };
}

async function getMedicine(actor, medicineId, client = db) {
  const { rows } = await client.query(`SELECT ${MEDICINE_COLUMNS} FROM medicines m WHERE m.medicine_id = $1`, [
    medicineId,
  ]);
  const medicine = rows[0];
  // Non-admins cannot see inactive medicines (same as the list).
  if (!medicine || (!medicine.is_active && actor.role !== ROLES.ADMIN)) throw AppError.notFound('Medicine not found');
  return medicine;
}

async function assertUniqueName(client, name, excludeId = null) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM medicines
      WHERE LOWER(medicine_name) = LOWER($1) AND ($2::bigint IS NULL OR medicine_id <> $2)
      LIMIT 1`,
    [name, excludeId]
  );
  if (rowCount) {
    throw AppError.conflict('A medicine with this name already exists', [
      { field: 'medicine_name', message: 'medicine_name already exists' },
    ]);
  }
}

/**
 * Serialises catalogue writes so two concurrent requests cannot both pass the
 * duplicate-name check (no unique index is imposed on existing data).
 */
async function lockCatalogue(client) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('medicines_catalogue'))");
}

async function createMedicine(actor, body) {
  const id = await db.withTransaction(async (client) => {
    await lockCatalogue(client);
    await assertUniqueName(client, body.medicine_name);
    const { rows } = await client.query(
      `INSERT INTO medicines (medicine_name, medicine_type, category, description, price, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
       RETURNING medicine_id`,
      [
        body.medicine_name,
        blankToNull(body.medicine_type),
        blankToNull(body.category),
        blankToNull(body.description),
        body.price ?? null,
      ]
    );
    return rows[0].medicine_id;
  });
  return getMedicine(actor, id);
}

const UPDATABLE = ['medicine_name', 'medicine_type', 'category', 'description', 'price'];

async function updateMedicine(actor, medicineId, body) {
  await db.withTransaction(async (client) => {
    await lockCatalogue(client);
    await getMedicine(actor, medicineId, client);
    if (body.medicine_name) await assertUniqueName(client, body.medicine_name, medicineId);

    const sets = [];
    const values = [];
    for (const key of UPDATABLE) {
      if (body[key] === undefined) continue;
      values.push(blankToNull(body[key]));
      sets.push(`${key} = $${values.length}`);
    }
    values.push(medicineId);
    await client.query(
      `UPDATE medicines SET ${sets.join(', ')}, updated_at = NOW() WHERE medicine_id = $${values.length}`,
      values
    );
  });
  return getMedicine(actor, medicineId);
}

async function setMedicineStatus(actor, medicineId, { is_active }) {
  await getMedicine(actor, medicineId);
  await db.query('UPDATE medicines SET is_active = $1, updated_at = NOW() WHERE medicine_id = $2', [
    is_active,
    medicineId,
  ]);
  return getMedicine(actor, medicineId);
}

/**
 * Loads the active catalogue medicines referenced by prescription items.
 * @param {Array<{medicine_id?: number}>} items
 * @returns {Promise<Map<number, {medicine_id: number, medicine_name: string}>>}
 * @throws 422 naming every item whose medicine_id is unknown or inactive
 */
async function getActiveMedicines(client, items) {
  const ids = [...new Set(items.map((it) => it.medicine_id).filter(Boolean))];
  if (!ids.length) return new Map();
  const { rows } = await client.query(
    `SELECT medicine_id, medicine_name, COALESCE(is_active, TRUE) AS is_active
       FROM medicines WHERE medicine_id = ANY($1::bigint[])`,
    [ids]
  );
  const found = new Map(rows.map((r) => [r.medicine_id, r]));
  const errors = [];
  items.forEach((item, i) => {
    if (!item.medicine_id) return;
    const m = found.get(item.medicine_id);
    const field = `items.${i}.medicine_id`;
    if (!m) errors.push({ field, message: 'Medicine not found', location: 'body' });
    else if (!m.is_active) errors.push({ field, message: `${m.medicine_name} is inactive`, location: 'body' });
  });
  if (errors.length) throw AppError.validation(errors);
  return found;
}

module.exports = {
  listMedicines,
  getMedicine,
  createMedicine,
  updateMedicine,
  setMedicineStatus,
  getActiveMedicines,
};
