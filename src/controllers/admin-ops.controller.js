'use strict';

const adminOpsService = require('../services/admin-ops.service');
const { sendSuccess } = require('../utils/response.util');

async function getDashboard(req, res) {
  const data = await adminOpsService.getDashboard();
  return sendSuccess(res, { message: 'Admin dashboard fetched successfully', data });
}

async function listAccessLogs(req, res) {
  const data = await adminOpsService.listAccessLogs(req.query);
  return sendSuccess(res, { message: 'Access logs fetched successfully', data });
}

async function getPatientsOverview(req, res) {
  const data = await adminOpsService.getPatientsOverview(req.query);
  return sendSuccess(res, { message: 'Patient overview fetched successfully', data });
}

async function getPatientRecord(req, res) {
  const data = await adminOpsService.getPatientRecord(req.params.patientId, req.user.user_id);
  return sendSuccess(res, { message: 'Patient record fetched successfully', data });
}

module.exports = { getDashboard, listAccessLogs, getPatientsOverview, getPatientRecord };
