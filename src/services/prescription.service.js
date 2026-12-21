'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { CONSULTATION_STATUS, PRESCRIBABLE_CONSULTATION_STATUSES } = require('../config/consultation-status');
const consultationService = require('./consultation.service');
const medicineService = require('./medicine.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { buildVersionHistory } = require('../utils/version-history.util');
const { clinicNow } = require('../utils/date-time.util');

const { COMPLETED } = CONSULTATION_STATUS;

// ---------------------------------------------------------------------------
// Shared query and mapping
// ---------------------------------------------------------------------------

const PRESCRIPTION_FROM = `
  FROM prescriptions p
  JOIN consultations c ON c.consultation_id = p.consultation_id
  JOIN patient_profiles pp ON pp.patient_id = p.patient_id
  JOIN users pu ON pu.user_id = pp.user_id
  JOIN doctor_profiles dp ON dp.doctor_id = p.doctor_id
  JOIN users du ON du.user_id = dp.user_id`;

const PRESCRIPTION_COLUMNS = `
  p.prescription_id, p.consultation_id, p.prescribed_date, p.general_instructions, p.version,
  c.appointment_id, c.consultation_date, c.diagnosis, c.status AS consultation_status,
  p.patient_id, pp.patient_code, pu.full_name AS patient_name, pu.phone AS patient_phone,
  pp.gender AS patient_gender, pp.date_of_birth AS patient_date_of_birth,
  p.doctor_id, du.full_name AS doctor_name, dp.specialization AS doctor_specialization,
  dp.qualification AS doctor_qualification, dp.registration_number AS doctor_registration_number,
  p.created_by, p.updated_by, p.created_at, p.updated_at`;

const ITEM_COLUMNS = `
  i.prescription_item_id, i.prescription_id, i.medicine_id, i.medicine_name,
  m.medicine_type, m.price AS unit_price, i.dosage, i.frequency, i.duration, i.instructions`;

const blankToNull = (v) => (v === '' ? null : v);

function toPrescription(row, items) {
  return {
    prescription_id: row.prescription_id,
    consultation_id: row.consultation_id,
    appointment_id: row.appointment_id,
    prescribed_date: row.prescribed_date,
    version: row.version,
    general_instructions: row.general_instructions,
    items,
    consultation: {
      consultation_id: row.consultation_id,
      consultation_date: row.consultation_date,
      diagnosis: row.diagnosis,
      status: row.consultation_status,
    },
    patient: {
      patient_id: row.patient_id,
      patient_code: row.patient_code,
      full_name: row.patient_name,
      phone: row.patient_phone,
      gender: row.patient_gender,
      date_of_birth: row.patient_date_of_birth,
    },
    doctor: {
      doctor_id: row.doctor_id,
      full_name: row.doctor_name,
      specialization: row.doctor_specialization,
      qualification: row.doctor_qualification,
      registration_number: row.doctor_registration_number,
    },
    created_by: row.created_by,
    updated_by: row.updated_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Items of several prescriptions, grouped by prescription_id, in entry order. */
async function loadItems(client, prescriptionIds) {
  const grouped = new Map(prescriptionIds.map((id) => [id, []]));
  if (!prescriptionIds.length) return grouped;
  const { rows } = await client.query(
    `SELECT ${ITEM_COLUMNS}
       FROM prescription_items i
       LEFT JOIN medicines m ON m.medicine_id = i.medicine_id
      WHERE i.prescription_id = ANY($1::bigint[])
      ORDER BY i.prescription_id, i.prescription_item_id`,
    [prescriptionIds]
  );
  for (const { prescription_id: pid, ...item } of rows) grouped.get(pid).push(item);
  return grouped;
}

/**
 * Same read scope as consultations: patients only see prescriptions of completed consultations.
 * Receptionists read every prescription (read-only routes) to bill the medicines.
 */
function applyScope(q, actor) {
  if (actor.role === ROLES.ADMIN || actor.role === ROLES.RECEPTIONIST) return;
  if (actor.role === ROLES.DOCTOR) q.add('p.doctor_id = ?', actor.doctorId);
  else if (actor.role === ROLES.PATIENT) q.add('p.patient_id = ? AND c.status = ?', actor.patientId, COMPLETED);
  else q.add('FALSE');
}

function applyFilters(q, f) {
  if (f.patient_id) q.add('p.patient_id = ?', f.patient_id);
  if (f.doctor_id) q.add('p.doctor_id = ?', f.doctor_id);
  if (f.consultation_id) q.add('p.consultation_id = ?', f.consultation_id);
  if (f.appointment_id) q.add('c.appointment_id = ?', f.appointment_id);
  if (f.from_date) q.add('p.prescribed_date >= ?', f.from_date);
  if (f.to_date) q.add('p.prescribed_date <= ?', f.to_date);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function listPrescriptions(actor, filters) {
  const { page, limit } = filters;
  const q = conditionBuilder();
  applyScope(q, actor);
  applyFilters(q, filters);
  const direction = filters.sort === 'asc' ? 'ASC' : 'DESC';

  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total
       FROM prescriptions p JOIN consultations c ON c.consultation_id = p.consultation_id
       ${q.where()}`,
    q.params
  );
  const { rows } = await db.query(
    `SELECT ${PRESCRIPTION_COLUMNS} ${PRESCRIPTION_FROM} ${q.where()}
      ORDER BY p.prescribed_date ${direction}, p.prescription_id ${direction}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  const items = await loadItems(
    db,
    rows.map((r) => r.prescription_id)
  );
  return {
    prescriptions: rows.map((r) => toPrescription(r, items.get(r.prescription_id))),
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

async function getPrescriptionDetails(actor, prescriptionId, client = db) {
  const q = conditionBuilder();
  q.add('p.prescription_id = ?', prescriptionId);
  applyScope(q, actor);
  const { rows } = await client.query(`SELECT ${PRESCRIPTION_COLUMNS} ${PRESCRIPTION_FROM} ${q.where()}`, q.params);
  if (!rows[0]) throw AppError.notFound('Prescription not found');
  const row = rows[0];

  const [items, authors] = await Promise.all([
    loadItems(client, [row.prescription_id]),
    client.query('SELECT user_id, full_name FROM users WHERE user_id = ANY($1::bigint[])', [
      [row.created_by, row.updated_by].filter(Boolean),
    ]),
  ]);
  const names = new Map(authors.rows.map((u) => [u.user_id, u.full_name]));
  const person = (userId) => (userId ? { user_id: userId, full_name: names.get(userId) || null } : null);

  const prescription = toPrescription(row, items.get(row.prescription_id));
  prescription.created_by = person(row.created_by);
  prescription.updated_by = person(row.updated_by);
  return prescription;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

/** Validates catalogue references and returns the rows to insert. */
async function resolveItems(client, items) {
  const medicines = await medicineService.getActiveMedicines(client, items);
  return items.map((it) => ({
    medicine_id: it.medicine_id || null,
    // A catalogue item always carries the catalogue name at the time of prescribing.
    medicine_name: it.medicine_id ? medicines.get(it.medicine_id).medicine_name : it.medicine_name,
    dosage: it.dosage,
    frequency: it.frequency,
    duration: it.duration,
    instructions: blankToNull(it.instructions) ?? null,
  }));
}

async function insertItems(client, prescriptionId, items) {
  const values = [];
  const tuples = items.map((it) => {
    values.push(prescriptionId, it.medicine_id, it.medicine_name, it.dosage, it.frequency, it.duration, it.instructions);
    const n = values.length;
    return `($${n - 6}, $${n - 5}, $${n - 4}, $${n - 3}, $${n - 2}, $${n - 1}, $${n})`;
  });
  await client.query(
    `INSERT INTO prescription_items
       (prescription_id, medicine_id, medicine_name, dosage, frequency, duration, instructions)
     VALUES ${tuples.join(', ')}`,
    values
  );
}

/**
 * Writes the prescription for a consultation. One prescription per
 * consultation (change it with PUT). The consultation must be In Progress or
 * Completed; patient and doctor are taken from it.
 */
async function createPrescription(actor, body) {
  const prescriptionId = await db.withTransaction(async (client) => {
    // Locking the consultation serialises concurrent creates for it.
    const consultation = await consultationService.lockForWrite(client, actor, body.consultation_id);

    if (!PRESCRIBABLE_CONSULTATION_STATUSES.includes(consultation.status)) {
      throw AppError.conflict(
        `A prescription cannot be written for a "${consultation.status}" consultation. Start the consultation first.`
      );
    }

    const existing = await client.query(
      'SELECT prescription_id FROM prescriptions WHERE consultation_id = $1 ORDER BY prescription_id LIMIT 1',
      [consultation.consultation_id]
    );
    if (existing.rows[0]) {
      throw AppError.conflict('This consultation already has a prescription', [
        {
          field: 'consultation_id',
          message: `Prescription ${existing.rows[0].prescription_id} already exists; update it instead`,
        },
      ]);
    }

    const items = await resolveItems(client, body.items);
    const { rows } = await client.query(
      `INSERT INTO prescriptions
         (consultation_id, patient_id, doctor_id, prescribed_date, general_instructions,
          version, created_by, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $6, NOW())
       RETURNING prescription_id`,
      [
        consultation.consultation_id,
        consultation.patient_id,
        consultation.doctor_id,
        clinicNow().date,
        blankToNull(body.general_instructions) ?? null,
        actor.userId,
      ]
    );
    await insertItems(client, rows[0].prescription_id, items);
    return rows[0].prescription_id;
  });

  return getPrescriptionDetails(actor, prescriptionId);
}

/** The content of a prescription version, as stored in prescription_versions.snapshot. */
function prescriptionData(row, items) {
  return {
    prescribed_date: row.prescribed_date,
    general_instructions: row.general_instructions,
    items: items.map(({ prescription_item_id, medicine_type, ...it }) => it),
    updated_at: row.updated_at,
    updated_by: row.updated_by?.user_id ?? row.updated_by ?? null,
  };
}

/**
 * Changes instructions and/or replaces the items. While the consultation is
 * not Completed the prescription is edited in place; afterwards the current
 * content is saved to prescription_versions, the version goes up by one and a
 * revision_reason is required.
 */
async function updatePrescription(actor, prescriptionId, body) {
  await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT p.*, c.status AS consultation_status
         FROM prescriptions p JOIN consultations c ON c.consultation_id = p.consultation_id
        WHERE p.prescription_id = $1
        FOR UPDATE OF p`,
      [prescriptionId]
    );
    const row = rows[0];
    const canWrite = actor.role === ROLES.ADMIN || (actor.role === ROLES.DOCTOR && row?.doctor_id === actor.doctorId);
    if (!row || !canWrite) throw AppError.notFound('Prescription not found');

    let { version } = row;
    if (row.consultation_status === COMPLETED) {
      if (!body.revision_reason) {
        throw AppError.validation([
          {
            field: 'revision_reason',
            message: 'revision_reason is required to change the prescription of a completed consultation',
            location: 'body',
          },
        ]);
      }
      const current = await loadItems(client, [row.prescription_id]);
      await client.query(
        `INSERT INTO prescription_versions (prescription_id, version, snapshot, revision_reason, changed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          row.prescription_id,
          row.version,
          JSON.stringify(prescriptionData(row, current.get(row.prescription_id))),
          body.revision_reason,
          actor.userId,
        ]
      );
      version += 1;
    }

    if (body.items) {
      const items = await resolveItems(client, body.items);
      await client.query('DELETE FROM prescription_items WHERE prescription_id = $1', [row.prescription_id]);
      await insertItems(client, row.prescription_id, items);
    }

    await client.query(
      `UPDATE prescriptions
          SET general_instructions = CASE WHEN $1::boolean THEN $2::text ELSE general_instructions END,
              version = $3, updated_by = $4, updated_at = NOW()
        WHERE prescription_id = $5`,
      [
        body.general_instructions !== undefined,
        blankToNull(body.general_instructions) ?? null,
        version,
        actor.userId,
        row.prescription_id,
      ]
    );
  });

  return getPrescriptionDetails(actor, prescriptionId);
}

async function getPrescriptionHistory(actor, prescriptionId) {
  const prescription = await getPrescriptionDetails(actor, prescriptionId);
  const { rows } = await db.query(
    `SELECT v.version, v.snapshot, v.revision_reason, v.changed_by, u.full_name AS changed_by_name, v.created_at
       FROM prescription_versions v
       LEFT JOIN users u ON u.user_id = v.changed_by
      WHERE v.prescription_id = $1
      ORDER BY v.version`,
    [prescriptionId]
  );

  return {
    prescription_id: prescription.prescription_id,
    current_version: prescription.version,
    versions: buildVersionHistory({
      currentVersion: prescription.version,
      currentData: prescriptionData(prescription, prescription.items),
      createdBy: prescription.created_by,
      createdAt: prescription.created_at,
      versionRows: rows,
    }),
  };
}

module.exports = {
  listPrescriptions,
  getPrescriptionDetails,
  createPrescription,
  updatePrescription,
  getPrescriptionHistory,
};
