'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const auditService = require('./audit.service');

const TEMPLATE_COLUMNS = `clinic_name, tagline, address, phone, email, registration, gstin, footer_note,
  gst_rate, registration_fee, updated_at`;

const UPDATABLE = [
  'clinic_name',
  'tagline',
  'address',
  'phone',
  'email',
  'registration',
  'gstin',
  'footer_note',
  'gst_rate',
  'registration_fee',
];

const blankToNull = (v) => (v === '' ? null : v);

/** NUMERIC -> number. */
const toTemplate = (row) => ({
  ...row,
  gst_rate: Number(row.gst_rate),
  registration_fee: Number(row.registration_fee),
});

/** The clinic's print template and billing defaults (the single clinic_settings row). */
async function getPrintTemplate(client = db) {
  const { rows } = await client.query(`SELECT ${TEMPLATE_COLUMNS} FROM clinic_settings WHERE setting_id = 1`);
  if (!rows[0]) throw AppError.notFound('Clinic settings are missing. Run the database migrations.');
  return toTemplate(rows[0]);
}

/** Partial update; logged in the audit log. */
async function updatePrintTemplate(userId, body) {
  return db.withTransaction(async (client) => {
    const fields = UPDATABLE.filter((f) => body[f] !== undefined);
    const { rows } = await client.query(
      `UPDATE clinic_settings
          SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(', ')}, updated_by = $${fields.length + 1}, updated_at = NOW()
        WHERE setting_id = 1
        RETURNING ${TEMPLATE_COLUMNS}`,
      [...fields.map((f) => blankToNull(body[f])), userId]
    );
    if (!rows[0]) throw AppError.notFound('Clinic settings are missing. Run the database migrations.');
    await auditService.log(
      { type: 'settings', label: `Updated print template (${fields.join(', ')})`, entityType: 'clinic_settings', entityId: 1, userId },
      client
    );
    return toTemplate(rows[0]);
  });
}

module.exports = { getPrintTemplate, updatePrintTemplate };
