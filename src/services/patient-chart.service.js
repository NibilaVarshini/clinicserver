'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { clinicNow } = require('../utils/date-time.util');
const { DOCUMENT_TYPES, detectFileType, fileNameFor } = require('../utils/file-type.util');
const { GOAL_TYPES, SECTION_KEYS } = require('../validators/patient-chart.validator');
const patientService = require('./patient.service');
const blobService = require('./blob.service');

/** Mount point of the API (src/app.js); document file_url values are API paths. */
const API_BASE = '/api/v1';

const blankToNull = (v) => (v === '' ? null : v);

/** { user_id, full_name } for created_by / updated_by / uploaded_by, or null. */
const toUserRef = (userId, fullName) => (userId ? { user_id: userId, full_name: fullName ?? null } : null);

/** Row of a re-evaluation, follow-up or note: created_by becomes { user_id, full_name }. */
const withCreatedBy = ({ created_by: createdBy, created_by_name: createdByName, created_at: createdAt, ...row }) => ({
  ...row,
  created_by: toUserRef(createdBy, createdByName),
  created_at: createdAt,
});

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/**
 * 404 unless the patient exists and the actor may see it: Admin any patient,
 * Doctor only patients they have a non-cancelled appointment with, Patient
 * only themselves. Receptionists are refused by the routes (403) before this.
 * Writes use the same check: patients are refused write routes by role.
 */
async function assertChartAccess(actor, patientId, client = db) {
  await patientService.assertCanViewPatient(actor, patientId, client);
  await patientService.findPatient(patientId, client);
}

/** Notes and documents: Admin, or the Doctor who wrote / uploaded them. */
function assertAuthorOrAdmin(actor, authorUserId, what, verb = 'delete') {
  if (actor.role === ROLES.ADMIN) return;
  if (actor.role === ROLES.DOCTOR && String(authorUserId) === String(actor.userId)) return;
  throw AppError.forbidden(`Only the doctor who added this ${what} or an admin can ${verb} it`);
}

// ---------------------------------------------------------------------------
// Assessment
// ---------------------------------------------------------------------------

const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const textSection = (keys, section = {}) => Object.fromEntries(keys.map((k) => [k, str(section[k])]));

/**
 * The full assessment shape with every key present: text as '' and numbers
 * as null when missing, treatment days sorted by day. Used on read and to
 * reset the keys a replaced section did not send.
 */
function normaliseAssessment(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const pain = data.pain || {};
  const treatment = data.treatment || {};
  const days = Array.isArray(treatment.days) ? treatment.days : [];

  return {
    mobile_2: str(data.mobile_2),
    occupation: str(data.occupation),
    height_cm: num(data.height_cm),
    weight_kg: num(data.weight_kg),
    complaints: str(data.complaints),
    pain: { ...textSection(SECTION_KEYS.pain, pain), vas: num(pain.vas) },
    history: textSection(SECTION_KEYS.history, data.history),
    observation: textSection(SECTION_KEYS.observation, data.observation),
    palpation: textSection(SECTION_KEYS.palpation, data.palpation),
    testing: textSection(SECTION_KEYS.testing, data.testing),
    diagnosis: str(data.diagnosis),
    problem_list: str(data.problem_list),
    treatment: {
      goal_type: GOAL_TYPES.includes(treatment.goal_type) ? treatment.goal_type : null,
      short_term_goal: str(treatment.short_term_goal),
      long_term_goal: str(treatment.long_term_goal),
      plan: str(treatment.plan),
      days: days
        .filter((d) => d && Number.isInteger(Number(d.day)))
        .map((d) => ({ day: Number(d.day), treatment: str(d.treatment) }))
        .sort((a, b) => a.day - b.day),
    },
  };
}

function toAssessment(patientId, row) {
  if (!row) {
    return { patient_id: patientId, version: 0, data: normaliseAssessment({}), updated_by: null, updated_at: null };
  }
  return {
    patient_id: row.patient_id,
    version: row.version,
    data: normaliseAssessment(row.data),
    updated_by: toUserRef(row.updated_by, row.updated_by_name),
    updated_at: row.updated_at,
  };
}

async function findAssessment(patientId, client = db) {
  const { rows } = await client.query(
    `SELECT a.patient_id, a.version, a.data, a.updated_by, u.full_name AS updated_by_name, a.updated_at
       FROM patient_assessments a
       LEFT JOIN users u ON u.user_id = a.updated_by
      WHERE a.patient_id = $1`,
    [patientId]
  );
  return toAssessment(patientId, rows[0]);
}

/**
 * Partial update by top-level key: a scalar sent replaces the stored value
 * (null / '' clears it); a section object sent replaces the whole section, so
 * its missing keys are reset to empty; keys not sent are left untouched.
 * With expected_version, a stale client gets 409 instead of overwriting.
 */
async function updateAssessment(actor, patientId, { expected_version: expectedVersion, ...changes }) {
  return db.withTransaction(async (client) => {
    await assertChartAccess(actor, patientId, client);

    const { rows } = await client.query(
      'SELECT data, version FROM patient_assessments WHERE patient_id = $1 FOR UPDATE',
      [patientId]
    );
    const current = rows[0];
    const currentVersion = current ? current.version : 0;

    if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
      throw AppError.conflict('The assessment was changed by someone else. Reload and try again', [
        { field: 'expected_version', message: `The current version is ${currentVersion}` },
      ]);
    }

    const data = normaliseAssessment({ ...normaliseAssessment(current && current.data), ...changes });

    await client.query(
      `INSERT INTO patient_assessments (patient_id, data, version, created_by, updated_by)
       VALUES ($1, $2, 1, $3, $3)
       ON CONFLICT (patient_id) DO UPDATE
         SET data = EXCLUDED.data,
             version = patient_assessments.version + 1,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
      [patientId, JSON.stringify(data), actor.userId]
    );

    return findAssessment(patientId, client);
  });
}

// ---------------------------------------------------------------------------
// Re-evaluations
// ---------------------------------------------------------------------------

/** Columns of a re-evaluation, selected from CTE / table alias `r` joined to its author `cu`. */
const REEVALUATION_SELECT = `
  SELECT r.reevaluation_id, r.reevaluation_date, r.pain_score, r.findings, r.plan,
         r.created_by, cu.full_name AS created_by_name, r.created_at
    FROM r LEFT JOIN users cu ON cu.user_id = r.created_by`;

const toReevaluation = withCreatedBy;

async function createReevaluation(actor, patientId, body) {
  await assertChartAccess(actor, patientId);
  const { rows } = await db.query(
    `WITH r AS (
       INSERT INTO patient_reevaluations (patient_id, reevaluation_date, pain_score, findings, plan, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       RETURNING *)
     ${REEVALUATION_SELECT}`,
    [
      patientId,
      body.reevaluation_date,
      body.pain_score ?? null,
      body.findings,
      blankToNull(body.plan ?? null),
      actor.userId,
    ]
  );
  return toReevaluation(rows[0]);
}

const REEVALUATION_FIELDS = ['reevaluation_date', 'pain_score', 'findings', 'plan'];

async function updateReevaluation(actor, patientId, reevaluationId, body) {
  await assertChartAccess(actor, patientId);
  const fields = REEVALUATION_FIELDS.filter((f) => body[f] !== undefined);
  const values = fields.map((f) => blankToNull(body[f]));
  const { rows } = await db.query(
    `WITH r AS (
       UPDATE patient_reevaluations
          SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(', ')},
              updated_by = $${fields.length + 1}, updated_at = NOW()
        WHERE patient_id = $${fields.length + 2} AND reevaluation_id = $${fields.length + 3}
        RETURNING *)
     ${REEVALUATION_SELECT}`,
    [...values, actor.userId, patientId, reevaluationId]
  );
  if (!rows[0]) throw AppError.notFound('Re-evaluation not found');
  return toReevaluation(rows[0]);
}

async function deleteReevaluation(actor, patientId, reevaluationId) {
  await assertChartAccess(actor, patientId);
  const { rowCount } = await db.query(
    'DELETE FROM patient_reevaluations WHERE patient_id = $1 AND reevaluation_id = $2',
    [patientId, reevaluationId]
  );
  if (!rowCount) throw AppError.notFound('Re-evaluation not found');
}

// ---------------------------------------------------------------------------
// Follow-ups
// ---------------------------------------------------------------------------

const FOLLOW_UP_SELECT = `
  SELECT r.follow_up_id, r.follow_up_date, r.findings, r.next_follow_up_date, r.remarks,
         r.created_by, cu.full_name AS created_by_name, r.created_at
    FROM r LEFT JOIN users cu ON cu.user_id = r.created_by`;

const toFollowUp = withCreatedBy;

/**
 * next_follow_up_date may not be before follow_up_date. `followUp` holds the
 * resulting values and `body` what the client sent: the error names a field
 * the client sent, so the app can show it on that input.
 * @throws 422
 */
function assertFollowUpDates(followUp, body) {
  if (!followUp.next_follow_up_date || followUp.next_follow_up_date >= followUp.follow_up_date) return;
  const error =
    body.next_follow_up_date !== undefined
      ? { field: 'next_follow_up_date', message: 'next_follow_up_date cannot be before follow_up_date' }
      : { field: 'follow_up_date', message: 'follow_up_date cannot be after next_follow_up_date' };
  throw AppError.validation([{ ...error, location: 'body' }]);
}

async function createFollowUp(actor, patientId, body) {
  assertFollowUpDates(body, body);
  await assertChartAccess(actor, patientId);
  const { rows } = await db.query(
    `WITH r AS (
       INSERT INTO patient_follow_ups
         (patient_id, follow_up_date, findings, next_follow_up_date, remarks, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       RETURNING *)
     ${FOLLOW_UP_SELECT}`,
    [
      patientId,
      body.follow_up_date,
      body.findings,
      body.next_follow_up_date ?? null,
      blankToNull(body.remarks ?? null),
      actor.userId,
    ]
  );
  return toFollowUp(rows[0]);
}

const FOLLOW_UP_FIELDS = ['follow_up_date', 'findings', 'next_follow_up_date', 'remarks'];

async function updateFollowUp(actor, patientId, followUpId, body) {
  return db.withTransaction(async (client) => {
    await assertChartAccess(actor, patientId, client);

    const { rows: currentRows } = await client.query(
      `SELECT follow_up_date, next_follow_up_date FROM patient_follow_ups
        WHERE patient_id = $1 AND follow_up_id = $2 FOR UPDATE`,
      [patientId, followUpId]
    );
    if (!currentRows[0]) throw AppError.notFound('Follow-up not found');
    assertFollowUpDates({ ...currentRows[0], ...body }, body);

    const fields = FOLLOW_UP_FIELDS.filter((f) => body[f] !== undefined);
    const values = fields.map((f) => blankToNull(body[f]));
    const { rows } = await client.query(
      `WITH r AS (
         UPDATE patient_follow_ups
            SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(', ')},
                updated_by = $${fields.length + 1}, updated_at = NOW()
          WHERE patient_id = $${fields.length + 2} AND follow_up_id = $${fields.length + 3}
          RETURNING *)
       ${FOLLOW_UP_SELECT}`,
      [...values, actor.userId, patientId, followUpId]
    );
    return toFollowUp(rows[0]);
  });
}

async function deleteFollowUp(actor, patientId, followUpId) {
  await assertChartAccess(actor, patientId);
  const { rowCount } = await db.query('DELETE FROM patient_follow_ups WHERE patient_id = $1 AND follow_up_id = $2', [
    patientId,
    followUpId,
  ]);
  if (!rowCount) throw AppError.notFound('Follow-up not found');
}

// ---------------------------------------------------------------------------
// Notes (edit and delete: Admin, or the doctor who wrote the note)
// ---------------------------------------------------------------------------

const NOTE_SELECT = `
  SELECT r.note_id, r.note_date, r.text, r.created_by, cu.full_name AS created_by_name, r.created_at
    FROM r LEFT JOIN users cu ON cu.user_id = r.created_by`;

const toNote = withCreatedBy;

async function createNote(actor, patientId, body) {
  await assertChartAccess(actor, patientId);
  const { rows } = await db.query(
    `WITH r AS (
       INSERT INTO patient_notes (patient_id, note_date, text, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING *)
     ${NOTE_SELECT}`,
    [patientId, body.note_date || clinicNow().date, body.text, actor.userId]
  );
  return toNote(rows[0]);
}

async function updateNote(actor, patientId, noteId, body) {
  await assertChartAccess(actor, patientId);
  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT created_by FROM patient_notes WHERE patient_id = $1 AND note_id = $2 FOR UPDATE',
      [patientId, noteId]
    );
    if (!rows[0]) throw AppError.notFound('Note not found');
    assertAuthorOrAdmin(actor, rows[0].created_by, 'note', 'edit');

    const { rows: updated } = await client.query(
      `WITH r AS (
         UPDATE patient_notes
            SET text = COALESCE($3, text),
                note_date = COALESCE($4, note_date),
                updated_by = $5,
                updated_at = NOW()
          WHERE patient_id = $1 AND note_id = $2
          RETURNING *)
       ${NOTE_SELECT}`,
      [patientId, noteId, body.text ?? null, body.note_date ?? null, actor.userId]
    );
    return toNote(updated[0]);
  });
}

async function deleteNote(actor, patientId, noteId) {
  await assertChartAccess(actor, patientId);
  const { rows } = await db.query('SELECT created_by FROM patient_notes WHERE patient_id = $1 AND note_id = $2', [
    patientId,
    noteId,
  ]);
  if (!rows[0]) throw AppError.notFound('Note not found');
  assertAuthorOrAdmin(actor, rows[0].created_by, 'note');
  await db.query('DELETE FROM patient_notes WHERE patient_id = $1 AND note_id = $2', [patientId, noteId]);
}

// ---------------------------------------------------------------------------
// Documents (files in Vercel Blob; blob_url never leaves the server)
// ---------------------------------------------------------------------------

const DOCUMENT_SELECT = `
  SELECT r.document_id, r.patient_id, r.name, r.content_type, r.size_bytes,
         r.uploaded_by, cu.full_name AS uploaded_by_name, r.uploaded_at
    FROM r LEFT JOIN users cu ON cu.user_id = r.uploaded_by`;

/** Public shape of a document: the file is downloaded through file_url (an API path) with the bearer token. */
const toDocument = (row) => ({
  document_id: row.document_id,
  name: row.name,
  content_type: row.content_type,
  size_bytes: row.size_bytes,
  file_url: `${API_BASE}/patients/${row.patient_id}/documents/${row.document_id}/file`,
  uploaded_by: toUserRef(row.uploaded_by, row.uploaded_by_name),
  uploaded_at: row.uploaded_at,
});

/**
 * Checks access and the file's real type, uploads to Vercel Blob, then
 * inserts the row. If the insert fails the uploaded blob is deleted again.
 */
async function uploadDocument(actor, patientId, { name }, file) {
  await assertChartAccess(actor, patientId);

  const contentType = detectFileType(file.buffer, DOCUMENT_TYPES);
  if (!contentType) {
    throw AppError.validation(
      [{ field: 'file', message: 'Only JPEG, PNG, WebP images and PDF documents are accepted', location: 'body' }],
      'Unsupported file type'
    );
  }

  const blob = await blobService.upload(
    `patients/${patientId}/documents/${fileNameFor(name, contentType)}`,
    file.buffer,
    contentType,
    blobService.ACCESS.DOCUMENT
  );

  try {
    return await db.withTransaction(async (client) => {
      const { rows } = await client.query(
        `WITH r AS (
           INSERT INTO patient_documents
             (patient_id, name, blob_url, blob_pathname, content_type, size_bytes, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *)
         ${DOCUMENT_SELECT}`,
        [patientId, name, blob.url, blob.pathname, contentType, file.size, actor.userId]
      );
      return toDocument(rows[0]);
    });
  } catch (err) {
    await blobService.remove(blob.url);
    throw err;
  }
}

async function findDocumentRow(patientId, documentId) {
  const { rows } = await db.query(
    `SELECT document_id, name, blob_url, content_type, size_bytes, uploaded_by
       FROM patient_documents WHERE patient_id = $1 AND document_id = $2`,
    [patientId, documentId]
  );
  if (!rows[0]) throw AppError.notFound('Document not found');
  return rows[0];
}

/** Quoted-string-safe ASCII file name plus an RFC 5987 UTF-8 name for clients that support it. */
function contentDisposition(name, contentType) {
  const ascii = fileNameFor(name, contentType);
  const ext = ascii.slice(ascii.lastIndexOf('.'));
  const utf8 = `${String(name).replace(/[\r\n"\\/]+/g, ' ').trim() || 'document'}${ext}`;
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`;
}

/** Streams the file after the access check. The blob URL is never exposed. */
async function streamDocument(actor, patientId, documentId, res) {
  await assertChartAccess(actor, patientId);
  const doc = await findDocumentRow(patientId, documentId);
  const { stream, size } = await blobService.open(doc.blob_url, blobService.ACCESS.DOCUMENT);

  res.status(200);
  res.setHeader('Content-Type', doc.content_type);
  res.setHeader('Content-Disposition', contentDisposition(doc.name, doc.content_type));
  res.setHeader('Content-Length', String(size || doc.size_bytes));
  res.setHeader('Cache-Control', 'private, no-store');
  await blobService.pipeTo(stream, res);
}

/** Changes only the display name; the stored file is untouched. */
async function renameDocument(actor, patientId, documentId, body) {
  await assertChartAccess(actor, patientId);
  const doc = await findDocumentRow(patientId, documentId);
  assertAuthorOrAdmin(actor, doc.uploaded_by, 'document', 'rename');
  const { rows } = await db.query(
    `WITH r AS (
       UPDATE patient_documents SET name = $3
        WHERE patient_id = $1 AND document_id = $2
        RETURNING *)
     ${DOCUMENT_SELECT}`,
    [patientId, documentId, body.name]
  );
  return toDocument(rows[0]);
}

/** Deletes the row, then the blob. A blob-delete failure is only logged: the row is gone either way. */
async function deleteDocument(actor, patientId, documentId) {
  await assertChartAccess(actor, patientId);
  const doc = await findDocumentRow(patientId, documentId);
  assertAuthorOrAdmin(actor, doc.uploaded_by, 'document');
  await db.query('DELETE FROM patient_documents WHERE patient_id = $1 AND document_id = $2', [patientId, documentId]);
  await blobService.remove(doc.blob_url);
}

// ---------------------------------------------------------------------------
// Chart (one call for the whole screen) and medical info
// ---------------------------------------------------------------------------

async function getChart(actor, patientId) {
  await assertChartAccess(actor, patientId);

  const [assessment, reevaluations, followUps, notes, documents] = await Promise.all([
    findAssessment(patientId),
    db.query(
      `WITH r AS (SELECT * FROM patient_reevaluations WHERE patient_id = $1)
       ${REEVALUATION_SELECT}
       ORDER BY r.reevaluation_date ASC, r.reevaluation_id ASC`,
      [patientId]
    ),
    db.query(
      `WITH r AS (SELECT * FROM patient_follow_ups WHERE patient_id = $1)
       ${FOLLOW_UP_SELECT}
       ORDER BY r.follow_up_date ASC, r.follow_up_id ASC`,
      [patientId]
    ),
    db.query(
      `WITH r AS (SELECT * FROM patient_notes WHERE patient_id = $1)
       ${NOTE_SELECT}
       ORDER BY r.note_date DESC, r.created_at DESC, r.note_id DESC`,
      [patientId]
    ),
    db.query(
      `WITH r AS (SELECT * FROM patient_documents WHERE patient_id = $1)
       ${DOCUMENT_SELECT}
       ORDER BY r.uploaded_at DESC, r.document_id DESC`,
      [patientId]
    ),
  ]);

  return {
    assessment,
    reevaluations: reevaluations.rows.map(toReevaluation),
    follow_ups: followUps.rows.map(toFollowUp),
    notes: notes.rows.map(toNote),
    documents: documents.rows.map(toDocument),
  };
}

/** Each array sent replaces the stored one (already trimmed and de-duplicated by the validator). */
async function updateMedicalInfo(actor, patientId, body) {
  await assertChartAccess(actor, patientId);
  const fields = ['allergies', 'medical_history'].filter((f) => body[f] !== undefined);
  await db.query(
    `UPDATE patient_profiles SET ${fields.map((f, i) => `${f} = $${i + 1}`).join(', ')}
      WHERE patient_id = $${fields.length + 1}`,
    [...fields.map((f) => body[f]), patientId]
  );
  // users.updated_at is the patient record's timestamp, as in updatePatient.
  await db.query(
    'UPDATE users SET updated_at = NOW() WHERE user_id = (SELECT user_id FROM patient_profiles WHERE patient_id = $1)',
    [patientId]
  );
  return patientService.findPatient(patientId);
}

module.exports = {
  normaliseAssessment,
  getChart,
  updateAssessment,
  createReevaluation,
  updateReevaluation,
  deleteReevaluation,
  createFollowUp,
  updateFollowUp,
  deleteFollowUp,
  createNote,
  updateNote,
  deleteNote,
  uploadDocument,
  streamDocument,
  renameDocument,
  deleteDocument,
  updateMedicalInfo,
};
