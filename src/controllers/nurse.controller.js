'use strict';

const nurseService = require('../services/nurse.service');
const { sendSuccess } = require('../utils/response.util');

const TEMP_PASSWORD_NOTE =
  'Share this temporary password securely. It is shown only once and must be changed at first login.';

async function createNurse(req, res) {
  const { nurse, temporaryPassword } = await nurseService.createNurse(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Nurse account created successfully',
    data: { nurse, temporary_password: temporaryPassword, note: TEMP_PASSWORD_NOTE },
  });
}

async function listNurses(req, res) {
  const data = await nurseService.listNurses(req.query);
  return sendSuccess(res, { message: 'Nurses fetched successfully', data });
}

async function getNurse(req, res) {
  const data = await nurseService.getNurse(req.params.nurseId);
  return sendSuccess(res, { message: 'Nurse fetched successfully', data });
}

async function updateNurse(req, res) {
  const data = await nurseService.updateNurse(req.params.nurseId, req.body);
  return sendSuccess(res, { message: 'Nurse updated successfully', data });
}

async function setNurseStatus(req, res) {
  const data = await nurseService.setNurseStatus(
    req.user.user_id,
    req.params.nurseId,
    req.body.is_active
  );
  return sendSuccess(res, {
    message: data.is_active ? 'Nurse activated successfully' : 'Nurse deactivated successfully',
    data,
  });
}

module.exports = {
  TEMP_PASSWORD_NOTE,
  createNurse,
  listNurses,
  getNurse,
  updateNurse,
  setNurseStatus,
};
