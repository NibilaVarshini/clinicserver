'use strict';

const receptionistService = require('../services/receptionist.service');
const { sendSuccess } = require('../utils/response.util');

const TEMP_PASSWORD_NOTE =
  'Share this temporary password securely. It is shown only once and must be changed at first login.';

async function createReceptionist(req, res) {
  const { receptionist, temporaryPassword } = await receptionistService.createReceptionist(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Receptionist account created successfully',
    data: { receptionist, temporary_password: temporaryPassword, note: TEMP_PASSWORD_NOTE },
  });
}

async function listReceptionists(req, res) {
  const data = await receptionistService.listReceptionists(req.query);
  return sendSuccess(res, { message: 'Receptionists fetched successfully', data });
}

async function getReceptionist(req, res) {
  const data = await receptionistService.getReceptionist(req.params.receptionistId);
  return sendSuccess(res, { message: 'Receptionist fetched successfully', data });
}

async function updateReceptionist(req, res) {
  const data = await receptionistService.updateReceptionist(req.params.receptionistId, req.body);
  return sendSuccess(res, { message: 'Receptionist updated successfully', data });
}

async function setReceptionistStatus(req, res) {
  const data = await receptionistService.setReceptionistStatus(
    req.user.user_id,
    req.params.receptionistId,
    req.body.is_active
  );
  return sendSuccess(res, {
    message: data.is_active ? 'Receptionist activated successfully' : 'Receptionist deactivated successfully',
    data,
  });
}

module.exports = {
  TEMP_PASSWORD_NOTE,
  createReceptionist,
  listReceptionists,
  getReceptionist,
  updateReceptionist,
  setReceptionistStatus,
};
