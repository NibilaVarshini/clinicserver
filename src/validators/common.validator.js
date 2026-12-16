'use strict';

const Joi = require('joi');
const { PASSWORD_REGEX, PASSWORD_RULE_MESSAGE } = require('../utils/password.util');
const { clinicNow } = require('../utils/date-time.util');

const email = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(150);

/** Digits with optional leading +, 7–15 digits (E.164 length). Spaces/dashes are stripped first. */
const phone = Joi.string()
  .trim()
  .replace(/[\s()-]/g, '')
  .pattern(/^\+?[0-9]{7,15}$/)
  .max(20)
  .messages({ 'string.pattern.base': '{{#label}} must be a valid phone number (7-15 digits, optional leading +)' });

const fullName = Joi.string().trim().min(2).max(150);

const password = Joi.string()
  .max(64)
  .pattern(PASSWORD_REGEX)
  .messages({ 'string.pattern.base': PASSWORD_RULE_MESSAGE });

const GENDERS = Object.freeze(['Male', 'Female', 'Other']);
const BLOOD_GROUPS = Object.freeze(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

const dateOfBirth = Joi.date().iso().min('1900-01-01').max('now').messages({
  'date.max': 'Date of birth cannot be in the future',
});

/** Case-insensitive input, stored in canonical form (e.g. "male" -> "Male"). */
const gender = Joi.string()
  .trim()
  .custom((value, helpers) => {
    const match = GENDERS.find((g) => g.toLowerCase() === value.toLowerCase());
    return match || helpers.error('any.only');
  })
  .messages({ 'any.only': `Gender must be one of ${GENDERS.join(', ')}` });

const bloodGroup = Joi.string()
  .trim()
  .uppercase()
  .valid(...BLOOD_GROUPS)
  .messages({ 'any.only': `Blood group must be one of ${BLOOD_GROUPS.join(', ')}` });

const address = Joi.string().trim().min(5).max(500);

/** 'YYYY-MM-DD' kept as a string (no timezone conversion). */
const isoDate = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .custom((value, helpers) => {
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value) ? value : helpers.error('date.base');
  })
  .messages({ 'string.pattern.base': '{{#label}} must be a date in YYYY-MM-DD format', 'date.base': '{{#label}} is not a valid date' });

/** isoDate that is not after today's clinic date. */
const pastOrToday = isoDate.custom((value, helpers) =>
  value > clinicNow().date ? helpers.message('{{#label}} cannot be in the future') : value
);

/** Amount that fits NUMERIC(12,2). More than 2 decimals is an error, not silently rounded. */
const money = Joi.number()
  .max(9999999999.99)
  .custom((value, helpers) =>
    Number(value.toFixed(2)) === value ? value : helpers.message('{{#label}} must have at most 2 decimal places')
  );

/** 'HH:MM' (24-hour) kept as a string. */
const time = Joi.string()
  .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
  .messages({ 'string.pattern.base': '{{#label}} must be a time in HH:MM (24-hour) format' });

/** Positive integer ID used in URL params and filters. */
const id = Joi.number().integer().positive();

/** Fields a client must never send to choose its own role. */
const forbiddenRoleFields = {
  role: Joi.any().forbidden(),
  roles: Joi.any().forbidden(),
  role_id: Joi.any().forbidden(),
  role_ids: Joi.any().forbidden(),
  role_name: Joi.any().forbidden(),
  is_active: Joi.any().forbidden(),
};

module.exports = {
  Joi,
  GENDERS,
  BLOOD_GROUPS,
  email,
  phone,
  fullName,
  password,
  dateOfBirth,
  gender,
  bloodGroup,
  address,
  isoDate,
  pastOrToday,
  money,
  time,
  id,
  forbiddenRoleFields,
};
