'use strict';

const db = require('../config/db');
const auditService = require('./audit.service');
const { PRINT_DOCUMENT_TYPES } = require('../config/billing');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');

const JOB_COLUMNS = `
  j.print_job_id, j.document_type, j.entity_label, j.payment_id, j.copy_no, j.reprint, j.printed_at,
  u.full_name AS printed_by_name, pay.bill_no`;
const JOB_FROM = `
  FROM print_jobs j
  LEFT JOIN users u ON u.user_id = j.printed_by
  LEFT JOIN payments pay ON pay.payment_id = j.payment_id`;

const labelOf = (type) => PRINT_DOCUMENT_TYPES.find((t) => t.id === type)?.label || type;
const toJob = (row) => ({ ...row, document_label: labelOf(row.document_type) });

function listDocumentTypes() {
  return { document_types: PRINT_DOCUMENT_TYPES };
}

async function listPrintJobs({ page, limit, document_type }) {
  const q = conditionBuilder();
  if (document_type) q.add('j.document_type = ?', document_type);
  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM print_jobs j ${q.where()}`, q.params);
  const { rows } = await db.query(
    `SELECT ${JOB_COLUMNS} ${JOB_FROM} ${q.where()}
      ORDER BY j.printed_at DESC, j.print_job_id DESC
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return { print_jobs: rows.map(toJob), pagination: buildPagination(page, limit, countResult.rows[0].total) };
}

async function createPrintJob(userId, { document_type, entity_label, reprint }) {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO print_jobs (document_type, entity_label, reprint, printed_by)
       VALUES ($1, $2, $3, $4) RETURNING print_job_id`,
      [document_type, entity_label, !!reprint, userId]
    );
    const jobId = rows[0].print_job_id;
    await auditService.log(
      {
        type: 'print',
        label: `${reprint ? 'Reprinted' : 'Printed'} ${labelOf(document_type)} · ${entity_label}`,
        entityType: 'print_job',
        entityId: jobId,
        userId,
      },
      client
    );
    const job = await client.query(`SELECT ${JOB_COLUMNS} ${JOB_FROM} WHERE j.print_job_id = $1`, [jobId]);
    return toJob(job.rows[0]);
  });
}

module.exports = { listDocumentTypes, listPrintJobs, createPrintJob };
