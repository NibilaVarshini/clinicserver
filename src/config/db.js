'use strict';

const { Pool, types } = require('pg');
const env = require('./env');

// BIGINT/BIGSERIAL ids -> JS numbers (ids stay far below 2^53).
types.setTypeParser(types.builtins.INT8, (v) => (v === null ? null : Number.parseInt(v, 10)));
// NUMERIC (consultation_fee) -> JS number.
types.setTypeParser(types.builtins.NUMERIC, (v) => (v === null ? null : Number.parseFloat(v)));
// DATE -> 'YYYY-MM-DD' string, avoiding timezone shifts from JS Date conversion.
types.setTypeParser(types.builtins.DATE, (v) => v);
// TIMESTAMP (without time zone) columns hold UTC values (the database runs in
// UTC and defaults to CURRENT_TIMESTAMP). Read them as UTC, not as the Node
// process's local time, so created_at is not shifted on an IST machine.
types.setTypeParser(types.builtins.TIMESTAMP, (v) =>
  v === null ? null : new Date(`${v.replace(' ', 'T')}Z`)
);
// TIME -> 'HH:MM' (seconds are always :00 for appointments and schedules).
types.setTypeParser(types.builtins.TIME, (v) => (v === null ? null : v.slice(0, 5)));

const { buildSslConfig, describeConnectionError } = require('../utils/db-connection.util');

const pool = new Pool({
  connectionString: env.db.url,
  max: env.db.poolMax,
  // On serverless, idle connections still use up a database slot, so close them sooner.
  idleTimeoutMillis: process.env.VERCEL ? 10000 : 30000,
  connectionTimeoutMillis: env.db.connectTimeoutMs,
  ssl: buildSslConfig({
    enabled: env.db.ssl,
    rejectUnauthorized: env.db.sslRejectUnauthorized,
    caPath: env.db.sslCaPath,
  }),
});

pool.on('error', (err) => {
  // An idle client errored (e.g. DB restarted). The pool discards it; just log.
  // eslint-disable-next-line no-console
  console.error('Unexpected PostgreSQL pool error:', err.message);
});

// Supabase's pooler on port 5432 runs in session mode: each client holds one
// database connection for its whole life, and every process using the project
// (local dev server, Vercel instances, pgAdmin...) shares a small limit, so
// requests soon fail with EMAXCONNSESSION. Port 6543 (transaction mode) shares
// connections.
try {
  const url = new URL(env.db.url);
  if (url.hostname.endsWith('.pooler.supabase.com') && (url.port || '5432') === '5432') {
    // eslint-disable-next-line no-console
    console.warn(
      'DATABASE_URL uses the Supabase pooler in session mode (port 5432). ' +
        'Use port 6543 (transaction mode) to avoid EMAXCONNSESSION errors.'
    );
  }
} catch {
  // Invalid URLs are already rejected by env validation.
}

/**
 * Runs a parameterized query on the pool.
 * @param {string} text SQL with $1, $2 ... placeholders
 * @param {Array} [params]
 */
function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Runs `fn(client)` inside a single transaction. Commits when fn resolves,
 * rolls back when it throws, and always releases the client.
 * @template T
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      // eslint-disable-next-line no-console
      console.error('Transaction rollback failed:', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

async function checkConnection() {
  await pool.query('SELECT 1');
}

function close() {
  return pool.end();
}

/** Human-readable hint for a connection error (never includes the password). */
function explainConnectionError(err) {
  return describeConnectionError(err, env.db.url);
}

module.exports = { pool, query, withTransaction, checkConnection, close, explainConnectionError };
