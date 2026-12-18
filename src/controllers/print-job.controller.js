'use strict';

const printJobService = require('../services/print-job.service');
const { sendSuccess } = require('../utils/response.util');

async function listDocumentTypes(req, res) {
  return sendSuccess(res, { message: 'Document types fetched successfully', data: printJobService.listDocumentTypes() });
}

async function listPrintJobs(req, res) {
  const data = await printJobService.listPrintJobs(req.query);
  return sendSuccess(res, { message: 'Print jobs fetched successfully', data });
}

async function createPrintJob(req, res) {
  const data = await printJobService.createPrintJob(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Print job recorded successfully', data });
}

module.exports = { listDocumentTypes, listPrintJobs, createPrintJob };
