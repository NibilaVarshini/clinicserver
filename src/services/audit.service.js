'use strict';

const db = require('../config/db');

/**
 * Writes one audit log row. Pass `client` inside a transaction so the log is
 * saved (or rolled back) with the change it describes.
 *
 * @param {{ type: string, label: string, entityType?: string, entityId?: number, userId?: number }} entry
 */
async function log({ type, label, entityType = null, entityId = null, userId = null }, client = db) {
  await client.query(
    `INSERT INTO audit_logs (log_type, label, entity_type, entity_id, user_id) VALUES ($1, $2, $3, $4, $5)`,
    [type, String(label).slice(0, 300), entityType, entityId, userId]
  );
}

/** Newest first, with the name of who did it. */
async function list({ limit = 50, type } = {}) {
  const params = [limit];
  const where = type ? 'WHERE l.log_type = $2' : '';
  if (type) params.push(type);
  const { rows } = await db.query(
    `SELECT l.log_id, l.log_type, l.label, l.entity_type, l.entity_id, l.created_at,
            u.full_name AS user_name
       FROM audit_logs l LEFT JOIN users u ON u.user_id = l.user_id
       ${where}
      ORDER BY l.created_at DESC, l.log_id DESC
      LIMIT $1`,
    params
  );
  return rows;
}

module.exports = { log, list };
