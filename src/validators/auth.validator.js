'use strict';

const {
  Joi,
  email,
  phone,
  fullName,
  password,
  dateOfBirth,
  gender,
  bloodGroup,
  address,
  forbiddenRoleFields,
} = require('./common.validator');
const { ALL_ROLES } = require('../config/roles');

const confirmPassword = (ref) =>
  Joi.string()
    .required()
    .valid(Joi.ref(ref))
    .messages({ 'any.only': 'Confirm password must match the password' });

const register = Joi.object({
  full_name: fullName.required(),
  email: email.required(),
  phone: phone.required(),
  password: password.required(),
  confirm_password: confirmPassword('password'),
  date_of_birth: dateOfBirth.required(),
  gender: gender.required(),
  blood_group: bloodGroup.required(),
  address: address.required(),
  emergency_contact_name: fullName.required(),
  emergency_contact_phone: phone.required(),
  ...forbiddenRoleFields,
});

const login = Joi.object({
  email: email.required(),
  // Policy is not enforced at login: just bound the length.
  password: Joi.string().min(1).max(128).required(),
  active_role: Joi.string().valid(...ALL_ROLES),
});

const refreshToken = Joi.object({
  refresh_token: Joi.string().trim().max(4096).required(),
});

const logout = Joi.object({
  refresh_token: Joi.string().trim().max(4096).when('all_devices', {
    is: true,
    then: Joi.optional(),
    otherwise: Joi.required(),
  }),
  all_devices: Joi.boolean().default(false),
});

const changePassword = Joi.object({
  current_password: Joi.string().min(1).max(128).required(),
  new_password: password.required(),
  confirm_password: confirmPassword('new_password'),
});

const forgotPassword = Joi.object({
  email: email.required(),
});

const otp = Joi.string()
  .trim()
  .pattern(/^\d{6}$/)
  .messages({ 'string.pattern.base': 'OTP must be a 6-digit code' });

const verifyOtp = Joi.object({
  email: email.required(),
  otp: otp.required(),
});

/** Either { reset_token } (from verify-otp) or { email, otp } directly. */
const resetPassword = Joi.object({
  reset_token: Joi.string().trim().max(256),
  email,
  otp,
  new_password: password.required(),
  confirm_password: confirmPassword('new_password'),
})
  .xor('reset_token', 'email')
  .and('email', 'otp')
  .messages({
    'object.xor': 'Provide either reset_token, or email and otp',
    'object.missing': 'Provide either reset_token, or email and otp',
    'object.and': 'email and otp must be provided together',
  });

module.exports = {
  register,
  login,
  refreshToken,
  logout,
  changePassword,
  forgotPassword,
  verifyOtp,
  resetPassword,
};
