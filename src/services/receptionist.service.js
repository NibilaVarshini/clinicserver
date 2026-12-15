'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const userService = require('./user.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');

/** Only users who currently hold the Receptionist role count as receptionists. */
const RECEPTIONIST_FROM = `
  FROM receptionist_profiles rp
  JOIN users u ON u.user_id = rp.user_id
  WHERE EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
     WHERE ur.user_id = u.user_id AND r.role_name = '${ROLES.RECEPTIONIST}')`;

/** Never includes password_hash or other auth secrets. */
const RECEPTIONIST_COLUMNS = `
  rp.receptionist_id, u.user_id, u.full_name, u.email, u.phone, u.profile_image,
  rp.shift, rp.joined_on, u.is_active,
  CASE WHEN u.is_active THEN 'active' ELSE 'inactive' END AS status,
  u.must_change_password, u.created_at, GREATEST(u.updated_at, rp.updated_at) AS updated_at`;

const SORTS = {
  newest: 'u.created_at DESC, rp.receptionist_id DESC',
  oldest: 'u.created_at ASC, rp.receptionist_id ASC',
  name: 'LOWER(u.full_name) ASC, rp.receptionist_id ASC',
};

/** RECEPTIONIST_FROM already has a WHERE, so extra conditions are AND-ed on. */
const andWhere = (q) => (q.conditions.length ? `AND ${q.conditions.join(' AND ')}` : '');

const blankToNull = (v) => (v === '' ? null : v);

async function listReceptionists({ page, limit, search, is_active, shift, sort }) {
  const q = conditionBuilder();
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(u.full_name ILIKE ? OR u.email ILIKE ? OR u.phone ILIKE ?)', term, term, term);
  }
  if (typeof is_active === 'boolean') q.add('u.is_active = ?', is_active);
  if (shift) q.add('LOWER(rp.shift) = LOWER(?)', shift);

  const countResult = await db.query(`SELECT COUNT(*)::int AS total ${RECEPTIONIST_FROM} ${andWhere(q)}`, q.params);
  const { rows } = await db.query(
    `SELECT ${RECEPTIONIST_COLUMNS} ${RECEPTIONIST_FROM} ${andWhere(q)}
      ORDER BY ${SORTS[sort] || SORTS.newest}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return { receptionists: rows, pagination: buildPagination(page, limit, countResult.rows[0].total) };
}

/** 404 unless the ID belongs to a user who currently holds the Receptionist role. */
async function getReceptionist(receptionistId, client = db, { forUpdate = false } = {}) {
  const { rows } = await client.query(
    `SELECT ${RECEPTIONIST_COLUMNS} ${RECEPTIONIST_FROM} AND rp.receptionist_id = $1${forUpdate ? ' FOR UPDATE OF rp' : ''}`,
    [receptionistId]
  );
  if (!rows[0]) throw AppError.notFound('Receptionist not found');
  return rows[0];
}

/** Creates the account, role and profile; returns the temporary password once. */
async function createReceptionist(data) {
  const { user, temporaryPassword } = await userService.createStaffAccount(ROLES.RECEPTIONIST, data);
  const { rows } = await db.query('SELECT receptionist_id FROM receptionist_profiles WHERE user_id = $1', [
    user.user_id,
  ]);
  const receptionist = await getReceptionist(rows[0].receptionist_id);
  return { receptionist, temporaryPassword };
}

const USER_FIELDS = ['full_name', 'email', 'phone', 'profile_image'];
const PROFILE_FIELDS = ['shift', 'joined_on'];

/** Builds "col = $n" pairs for the fields present in `body`. */
function setClause(body, fields, transform = {}) {
  const sets = [];
  const values = [];
  for (const f of fields) {
    if (body[f] === undefined) continue;
    values.push(blankToNull(body[f]));
    sets.push(`${f} = ${transform[f] ? transform[f](`$${values.length}`) : `$${values.length}`}`);
  }
  return { sets, values };
}

/** Partial update of account (users) and work details (receptionist_profiles). */
async function updateReceptionist(receptionistId, body) {
  await db.withTransaction(async (client) => {
    const current = await getReceptionist(receptionistId, client, { forUpdate: true });

    const changed = {};
    if (body.email && body.email.toLowerCase() !== (current.email || '').toLowerCase()) changed.email = body.email;
    if (body.phone && body.phone !== current.phone) changed.phone = body.phone;
    await userService.assertUniqueContact(client, changed, current.user_id);

    // Emails are stored lower-case, as at creation.
    const user = setClause(body, USER_FIELDS, { email: (p) => `LOWER(${p})` });
    if (user.sets.length) {
      await client.query(
        `UPDATE users SET ${user.sets.join(', ')}, updated_at = NOW() WHERE user_id = $${user.values.length + 1}`,
        [...user.values, current.user_id]
      );
    }

    const profile = setClause(body, PROFILE_FIELDS);
    if (profile.sets.length) {
      await client.query(
        `UPDATE receptionist_profiles SET ${profile.sets.join(', ')}, updated_at = NOW()
          WHERE receptionist_id = $${profile.values.length + 1}`,
        [...profile.values, current.receptionist_id]
      );
    }
  });
  return getReceptionist(receptionistId);
}

/** Deactivating revokes every session; an admin cannot deactivate their own account. */
async function setReceptionistStatus(actingUserId, receptionistId, isActive) {
  const current = await getReceptionist(receptionistId);
  await userService.setUserStatus(actingUserId, current.user_id, isActive);
  return getReceptionist(receptionistId);
}

module.exports = {
  listReceptionists,
  getReceptionist,
  createReceptionist,
  updateReceptionist,
  setReceptionistStatus,
};
