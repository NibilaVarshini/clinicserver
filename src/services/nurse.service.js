'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const userService = require('./user.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');

/** Only users who currently hold the Nurse role count as nurses. */
const NURSE_FROM = `
  FROM nurse_profiles np
  JOIN users u ON u.user_id = np.user_id
  WHERE EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
     WHERE ur.user_id = u.user_id AND r.role_name = '${ROLES.NURSE}')`;

/** Never includes password_hash or other auth secrets. */
const NURSE_COLUMNS = `
  np.nurse_id, u.user_id, u.full_name, u.email, u.phone, u.profile_image,
  np.shift, np.joined_on, u.is_active,
  CASE WHEN u.is_active THEN 'active' ELSE 'inactive' END AS status,
  u.must_change_password, u.created_at, GREATEST(u.updated_at, np.updated_at) AS updated_at`;

const SORTS = {
  newest: 'u.created_at DESC, np.nurse_id DESC',
  oldest: 'u.created_at ASC, np.nurse_id ASC',
  name: 'LOWER(u.full_name) ASC, np.nurse_id ASC',
};

/** NURSE_FROM already has a WHERE, so extra conditions are AND-ed on. */
const andWhere = (q) => (q.conditions.length ? `AND ${q.conditions.join(' AND ')}` : '');

const blankToNull = (v) => (v === '' ? null : v);

async function listNurses({ page, limit, search, is_active, shift, sort }) {
  const q = conditionBuilder();
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(u.full_name ILIKE ? OR u.email ILIKE ? OR u.phone ILIKE ?)', term, term, term);
  }
  if (typeof is_active === 'boolean') q.add('u.is_active = ?', is_active);
  if (shift) q.add('LOWER(np.shift) = LOWER(?)', shift);

  const countResult = await db.query(`SELECT COUNT(*)::int AS total ${NURSE_FROM} ${andWhere(q)}`, q.params);
  const { rows } = await db.query(
    `SELECT ${NURSE_COLUMNS} ${NURSE_FROM} ${andWhere(q)}
      ORDER BY ${SORTS[sort] || SORTS.newest}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return { nurses: rows, pagination: buildPagination(page, limit, countResult.rows[0].total) };
}

/** 404 unless the ID belongs to a user who currently holds the Nurse role. */
async function getNurse(nurseId, client = db, { forUpdate = false } = {}) {
  const { rows } = await client.query(
    `SELECT ${NURSE_COLUMNS} ${NURSE_FROM} AND np.nurse_id = $1${forUpdate ? ' FOR UPDATE OF np' : ''}`,
    [nurseId]
  );
  if (!rows[0]) throw AppError.notFound('Nurse not found');
  return rows[0];
}

/** Creates the account, role and profile; returns the temporary password once. */
async function createNurse(data) {
  const { user, temporaryPassword } = await userService.createStaffAccount(ROLES.NURSE, data);
  const { rows } = await db.query('SELECT nurse_id FROM nurse_profiles WHERE user_id = $1', [
    user.user_id,
  ]);
  const nurse = await getNurse(rows[0].nurse_id);
  return { nurse, temporaryPassword };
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

/** Partial update of account (users) and work details (nurse_profiles). */
async function updateNurse(nurseId, body) {
  await db.withTransaction(async (client) => {
    const current = await getNurse(nurseId, client, { forUpdate: true });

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
        `UPDATE nurse_profiles SET ${profile.sets.join(', ')}, updated_at = NOW()
          WHERE nurse_id = $${profile.values.length + 1}`,
        [...profile.values, current.nurse_id]
      );
    }
  });
  return getNurse(nurseId);
}

/** Deactivating revokes every session; an admin cannot deactivate their own account. */
async function setNurseStatus(actingUserId, nurseId, isActive) {
  const current = await getNurse(nurseId);
  await userService.setUserStatus(actingUserId, current.user_id, isActive);
  return getNurse(nurseId);
}

module.exports = {
  listNurses,
  getNurse,
  createNurse,
  updateNurse,
  setNurseStatus,
};
