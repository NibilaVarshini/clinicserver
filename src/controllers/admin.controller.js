'use strict';

const userService = require('../services/user.service');
const { ROLES } = require('../config/roles');
const { sendSuccess } = require('../utils/response.util');

const TEMP_PASSWORD_NOTE =
  'Share this temporary password securely. It is shown only once and must be changed at first login.';

async function createDoctor(req, res) {
  const { user, profile, temporaryPassword } = await userService.createStaffAccount(ROLES.DOCTOR, req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Doctor account created successfully',
    data: {
      user,
      doctor_profile: profile,
      temporary_password: temporaryPassword,
      note: TEMP_PASSWORD_NOTE,
    },
  });
}

async function createReceptionist(req, res) {
  const { user, profile, temporaryPassword } = await userService.createStaffAccount(ROLES.RECEPTIONIST, req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Receptionist account created successfully',
    data: {
      user,
      receptionist_profile: profile,
      temporary_password: temporaryPassword,
      note: TEMP_PASSWORD_NOTE,
    },
  });
}

async function listUsers(req, res) {
  const { users, meta } = await userService.listUsers(req.query);
  return sendSuccess(res, { message: 'Users fetched successfully', data: { users }, meta });
}

async function getUser(req, res) {
  const data = await userService.getUserDetails(req.params.userId);
  return sendSuccess(res, { message: 'User fetched successfully', data });
}

async function updateUserStatus(req, res) {
  const user = await userService.setUserStatus(req.user.user_id, req.params.userId, req.body.is_active);
  return sendSuccess(res, {
    message: user.is_active ? 'User activated successfully' : 'User deactivated successfully',
    data: user,
  });
}

module.exports = { createDoctor, createReceptionist, listUsers, getUser, updateUserStatus };
