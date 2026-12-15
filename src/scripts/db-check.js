'use strict';

/**
 * Step-by-step PostgreSQL connectivity diagnosis.
 *
 *   npm run db:check
 *
 * Only DATABASE_URL (and the optional DB_SSL* / DB_CONNECT_TIMEOUT_MS
 * settings) are needed: the JWT settings are not required here. The password
 * is never printed. Every query is read-only.
 */

const path = require('path');
const dns = require('dns').promises;
const net = require('net');

require('dotenv').config({ path: process.env.ENV_FILE || path.resolve(__dirname, '../../.env'), quiet: true });

const { Client } = require('pg');
const { buildSslConfig, describeUrl, maskUrl, describeConnectionError } = require('../utils/db-connection.util');

/* eslint-disable no-console */

const bool = (v, dflt) => (v === undefined || v === '' ? dflt : String(v).toLowerCase() === 'true');

const settings = {
  url: process.env.DATABASE_URL || '',
  ssl: bool(process.env.DB_SSL, false),
  rejectUnauthorized: bool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true),
  caPath: process.env.DB_SSL_CA || '',
  timeoutMs: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10000,
};

const ok = (msg) => console.log(`  ✔ ${msg}`);
const bad = (msg) => console.log(`  ✖ ${msg}`);
const info = (msg) => console.log(`    ${msg}`);
const step = (n, title) => console.log(`\n[${n}] ${title}`);

function tcpProbe(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.connect({ host, port });
    const done = (result) => {
      socket.destroy();
      resolve({ ...result, ms: Date.now() - started });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done({ ok: true }));
    socket.once('timeout', () => done({ ok: false, code: 'ETIMEDOUT', message: 'timeout' }));
    socket.once('error', (err) => done({ ok: false, code: err.code, message: err.message }));
  });
}

async function main() {
  console.log('PostgreSQL connection check');

  // 1. URL ------------------------------------------------------------------
  step(1, 'DATABASE_URL');
  if (!settings.url) {
    bad('DATABASE_URL is not set. Add it to .env');
    return false;
  }
  const u = describeUrl(settings.url);
  if (!u || !['postgres', 'postgresql'].includes(u.protocol)) {
    bad('DATABASE_URL is not a valid postgresql:// URL.');
    info('Format: postgresql://USER:PASSWORD@HOST:5432/DATABASE');
    info('URL-encode special characters in the password: @ → %40, # → %23, / → %2F, : → %3A');
    return false;
  }
  ok(maskUrl(settings.url));
  info(`host=${u.host}  port=${u.port}  database=${u.database}  user=${u.user}  password=${u.hasPassword ? 'set' : 'MISSING'}`);
  info(`sslmode in URL=${u.sslmode}  DB_SSL=${settings.ssl}  DB_SSL_REJECT_UNAUTHORIZED=${settings.rejectUnauthorized}` +
    `  DB_SSL_CA=${settings.caPath || '(none)'}  timeout=${settings.timeoutMs}ms`);
  if (['localhost', '127.0.0.1', '::1'].includes(u.host)) {
    info('Note: host is this computer. If the database is in the cloud, use the host shown in pgAdmin');
    info('      (Server → Properties → Connection → Host name/address).');
  }

  // 2. DNS ------------------------------------------------------------------
  step(2, `DNS lookup of ${u.host}`);
  let addresses;
  try {
    addresses = await dns.lookup(u.host, { all: true });
    ok(addresses.map((a) => a.address).join(', '));
  } catch (err) {
    bad(`Cannot resolve "${u.host}" (${err.code}).`);
    info('The hostname is misspelled, or this network/VPN cannot resolve it.');
    return false;
  }

  // 3. TCP ------------------------------------------------------------------
  step(3, `TCP connection to ${u.host}:${u.port}`);
  const tcp = await tcpProbe(u.host, u.port, settings.timeoutMs);
  if (!tcp.ok) {
    bad(`${tcp.code || 'Error'}: ${tcp.message} after ${tcp.ms}ms`);
    if (tcp.code === 'ETIMEDOUT') {
      info('Packets are not getting through. Most likely:');
      info(' • the cloud firewall / security group does not allow this computer\'s public IP');
      info('   (Azure: Networking → Add client IP; AWS RDS: security group inbound 5432);');
      info(' • a VPN/proxy such as Cloudflare WARP or the office network blocks outbound port 5432;');
      info(' • the port is wrong (some providers use 6543 / 25060 / custom ports);');
      info(' • a serverless database is waking up: retry, or raise DB_CONNECT_TIMEOUT_MS.');
      info('If pgAdmin on this same computer connects, compare its host/port with .env.');
    } else if (tcp.code === 'ECONNREFUSED') {
      info('The host is reachable but nothing listens on this port. Check the port number.');
    } else if (tcp.code === 'EHOSTUNREACH' || tcp.code === 'ENETUNREACH') {
      info('No network route to the host. Check VPN / network connection.');
    }
    return false;
  }
  ok(`reachable in ${tcp.ms}ms`);

  // 4. PostgreSQL login -----------------------------------------------------
  step(4, 'PostgreSQL login');
  let ssl;
  try {
    ssl = buildSslConfig({ enabled: settings.ssl, rejectUnauthorized: settings.rejectUnauthorized, caPath: settings.caPath });
  } catch (err) {
    bad(`Cannot read DB_SSL_CA file: ${err.message}`);
    return false;
  }

  const client = new Client({ connectionString: settings.url, ssl, connectionTimeoutMillis: settings.timeoutMs });
  try {
    await client.connect();
  } catch (err) {
    bad(err.message);
    info(`Hint: ${describeConnectionError(err, settings.url)}`);
    if (!settings.ssl && u.sslmode === '(not set)') info('Most cloud providers require SSL: try DB_SSL=true.');
    await client.end().catch(() => {});
    return false;
  }

  let allGood = true;
  try {
    const { rows } = await client.query(
      `SELECT version() AS version, current_database() AS db, current_user AS usr,
              inet_client_addr()::text AS client_ip,
              (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl_in_use`
    );
    const r = rows[0];
    ok(`connected as "${r.usr}" to "${r.db}"`);
    info(r.version.split(',')[0]);
    info(`SSL in use: ${r.ssl_in_use === null ? 'unknown' : r.ssl_in_use}  |  client IP seen by server: ${r.client_ip || 'n/a'}`);

    // 5. Schema -------------------------------------------------------------
    step(5, 'Schema');
    const required = ['roles', 'users', 'user_roles', 'doctor_profiles', 'patient_profiles'];
    const fromMigration = ['refresh_tokens', 'password_reset_otps'];
    const { rows: tables } = await client.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_name = ANY($1::text[])`,
      [[...required, ...fromMigration]]
    );
    const present = new Set(tables.map((t) => t.table_name));

    const missingRequired = required.filter((t) => !present.has(t));
    if (missingRequired.length) {
      bad(`Existing tables missing: ${missingRequired.join(', ')}`);
      info('Create them with your schema script before running the migration.');
      allGood = false;
    } else {
      ok(`Existing tables present: ${required.join(', ')}`);
      const { rows: roles } = await client.query('SELECT role_name FROM roles ORDER BY role_id');
      info(`roles: ${roles.map((x) => x.role_name).join(', ') || '(none — run npm run migrate)'}`);
    }

    const { rows: extra } = await client.query(
      `SELECT
         EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'users'
                    AND column_name = 'must_change_password') AS must_change_password,
         to_regclass('patient_code_seq') IS NOT NULL AS patient_code_seq`
    );
    const migrated =
      fromMigration.every((t) => present.has(t)) && extra[0].must_change_password && extra[0].patient_code_seq;
    if (migrated) ok('Auth migration applied (refresh_tokens, password_reset_otps, patient_code_seq, must_change_password)');
    else info('Auth migration not applied yet → run: npm run migrate');

    // Consultations / prescriptions / medicines (existing tables + migration 003)
    const clinical = ['consultations', 'patient_vitals', 'medicines', 'prescriptions', 'prescription_items'];
    const { rows: clinicalRows } = await client.query(
      `SELECT
         ARRAY(SELECT t FROM unnest($1::text[]) t WHERE to_regclass(t) IS NULL) AS missing,
         to_regclass('consultation_versions') IS NOT NULL AS consultation_versions,
         to_regclass('prescription_versions') IS NOT NULL AS prescription_versions,
         EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'consultations'
                    AND column_name = 'mobility_assessment') AS mobility_assessment`,
      [clinical]
    );
    const c = clinicalRows[0];
    if (c.missing.length) {
      bad(`Clinical tables missing: ${c.missing.join(', ')}`);
      allGood = false;
    } else if (c.consultation_versions && c.prescription_versions && c.mobility_assessment) {
      ok('Consultation migration applied (consultation_versions, prescription_versions, mobility_assessment)');
    } else {
      info('Consultation migration not applied yet → run: npm run migrate');
    }

    const { rows: recRows } = await client.query(
      `SELECT to_regclass('receptionist_profiles') IS NOT NULL AS present,
              (SELECT COUNT(*)::int FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
                WHERE r.role_name = 'Receptionist') AS receptionists`
    );
    if (recRows[0].present) {
      const { rows: [{ missing }] } = await client.query(
        `SELECT COUNT(*)::int AS missing
           FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
          WHERE r.role_name = 'Receptionist'
            AND NOT EXISTS (SELECT 1 FROM receptionist_profiles rp WHERE rp.user_id = ur.user_id)`
      );
      ok(`Receptionist migration applied (${recRows[0].receptionists} receptionist(s), ${missing} without a profile)`);
    } else {
      info('Receptionist migration not applied yet → run: npm run migrate');
    }
  } finally {
    await client.end().catch(() => {});
  }

  return allGood;
}

main()
  .then((success) => {
    console.log(success ? '\nAll checks passed.' : '\nCheck failed. Fix the item marked ✖ above and run again.');
    process.exitCode = success ? 0 : 1;
  })
  .catch((err) => {
    console.error(`\nUnexpected error: ${err.message}`);
    process.exitCode = 1;
  });
