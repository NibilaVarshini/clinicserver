'use strict';

/**
 * Generates a unique patient code such as PT-2026-000042.
 * Uses the patient_code_seq sequence so concurrent registrations never
 * collide; the UNIQUE constraint on patient_profiles.patient_code is a
 * final safety net.
 *
 * @param {import('pg').PoolClient} client client of the active transaction
 * @returns {Promise<string>}
 */
async function generatePatientCode(client) {
  const { rows } = await client.query("SELECT nextval('patient_code_seq') AS seq");
  const year = new Date().getFullYear();
  const serial = String(rows[0].seq).padStart(6, '0');
  return `PT-${year}-${serial}`;
}

module.exports = { generatePatientCode };
