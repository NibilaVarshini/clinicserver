'use strict';

const fs = require('fs');

/**
 * Builds the `ssl` option for node-postgres.
 * Shared by the app (src/config/db.js) and `npm run db:check` so both
 * connect exactly the same way.
 *
 * @param {{ enabled: boolean, rejectUnauthorized?: boolean, caPath?: string }} opts
 * @returns {false | import('tls').ConnectionOptions}
 */
function buildSslConfig({ enabled, rejectUnauthorized = true, caPath = '' }) {
  if (!enabled) return false;
  const ssl = { rejectUnauthorized };
  if (caPath) ssl.ca = fs.readFileSync(caPath, 'utf8');
  return ssl;
}

/** Returns { host, port, database, user, sslmode } from a connection URL, without the password. */
function describeUrl(connectionString) {
  try {
    const url = new URL(connectionString);
    return {
      protocol: url.protocol.replace(':', ''),
      host: url.hostname,
      port: Number(url.port || 5432),
      database: decodeURIComponent(url.pathname.replace(/^\//, '')),
      user: decodeURIComponent(url.username),
      hasPassword: Boolean(url.password),
      sslmode: url.searchParams.get('sslmode') || '(not set)',
    };
  } catch {
    return null;
  }
}

/** The URL with the password replaced by ****. */
function maskUrl(connectionString) {
  try {
    const url = new URL(connectionString);
    if (url.password) url.password = '****';
    return url.toString();
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}

/**
 * One-line, actionable explanation of a connection failure. Never includes
 * the password.
 */
function describeConnectionError(err, connectionString) {
  const info = describeUrl(connectionString);
  const target = info ? `${info.host}:${info.port}` : 'the database host';
  const msg = String(err && err.message ? err.message : err);
  const code = err && err.code;

  if (/timeout/i.test(msg) || code === 'ETIMEDOUT') {
    return (
      `Could not reach ${target} (timeout). The host/port may be wrong, the cloud firewall may not allow ` +
      'this machine\'s IP, or a VPN/proxy (e.g. Cloudflare WARP) may block port 5432.'
    );
  }
  if (code === 'ECONNREFUSED') return `${target} refused the connection: nothing is listening on that port.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `Hostname in DATABASE_URL could not be resolved (${target}).`;
  if (code === 'ECONNRESET') return `${target} closed the connection. The server may require SSL: try DB_SSL=true.`;
  if (code === '28P01') return 'Authentication failed: wrong username or password in DATABASE_URL.';
  if (code === '3D000') return `Database "${info ? info.database : ''}" does not exist on ${target}.`;
  if (code === '28000' || /pg_hba\.conf/i.test(msg)) {
    return (
      `${target} rejected this client (pg_hba). Allow this machine's IP in the server firewall/pg_hba, ` +
      'and set DB_SSL=true if the server requires SSL.'
    );
  }
  if (/ssl|certificate|self[- ]signed/i.test(msg)) {
    return (
      `SSL problem with ${target}: ${msg}. Check DB_SSL, set DB_SSL_CA to your provider's CA bundle, ` +
      'or (only for self-signed certificates) DB_SSL_REJECT_UNAUTHORIZED=false.'
    );
  }
  return `${msg}${code ? ` (code ${code})` : ''}`;
}

module.exports = { buildSslConfig, describeUrl, maskUrl, describeConnectionError };
