'use strict';

const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/response.util');

const requestMeta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });

async function register(req, res) {
  const data = await authService.registerPatient(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Registration successful. Please log in to continue.',
    data,
  });
}

async function login(req, res) {
  const data = await authService.login(req.body, requestMeta(req));
  return sendSuccess(res, { message: 'Login successful', data });
}

async function refreshToken(req, res) {
  const data = await authService.refreshTokens(req.body.refresh_token, requestMeta(req));
  return sendSuccess(res, { message: 'Token refreshed successfully', data });
}

async function logout(req, res) {
  await authService.logout(req.user.user_id, req.body);
  return sendSuccess(res, {
    message: req.body.all_devices ? 'Logged out from all devices' : 'Logout successful',
    data: {},
  });
}

async function me(req, res) {
  const data = await authService.getMe(req.user.user_id, req.user.active_role);
  return sendSuccess(res, { message: 'User fetched successfully', data });
}

async function updateMe(req, res) {
  const data = await authService.updateMe(req.user.user_id, req.user.active_role, req.body);
  return sendSuccess(res, { message: 'Profile updated successfully', data });
}

async function uploadMyPhoto(req, res) {
  const data = await authService.setMyPhoto(req.user.user_id, req.file);
  return sendSuccess(res, { message: 'Profile photo updated successfully', data });
}

async function deleteMyPhoto(req, res) {
  const data = await authService.clearMyPhoto(req.user.user_id);
  return sendSuccess(res, { message: 'Profile photo removed successfully', data });
}

async function changePassword(req, res) {
  await authService.changePassword(req.user.user_id, req.body);
  return sendSuccess(res, {
    message: 'Password changed successfully. Please log in again on all devices.',
    data: {},
  });
}

async function forgotPassword(req, res) {
  const { message } = await authService.forgotPassword(req.body.email);
  return sendSuccess(res, { message, data: {} });
}

async function verifyOtp(req, res) {
  const data = await authService.verifyOtp(req.body);
  return sendSuccess(res, { message: 'OTP verified successfully', data });
}

async function resetPassword(req, res) {
  await authService.resetPassword(req.body);
  return sendSuccess(res, {
    message: 'Password has been reset successfully. Please log in with your new password.',
    data: {},
  });
}

module.exports = {
  register,
  login,
  refreshToken,
  logout,
  me,
  updateMe,
  uploadMyPhoto,
  deleteMyPhoto,
  changePassword,
  forgotPassword,
  verifyOtp,
  resetPassword,
};
