'use strict';

const {
  Joi,
  GENDERS,
  email,
  phone,
  fullName,
  password,
  dateOfBirth,
  gender,
  bloodGroup,
  address,
  isoDate,
  id,
  forbiddenRoleFields,
} = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { ALL_STATUSES } = require('../config/appointment-status');

/** Fields nobody may set through the patient endpoints. */
const lockedFields = {
  ...forbiddenRoleFields,
  user_id: Joi.any().forbidden(),
  patient_id: Joi.any().forbidden(),
  patient_code: Joi.any().forbidden(),
  password_hash: Joi.any().forbidden(),
  must_change_password: Joi.any().forbidden(),
};

/**
 * POST /patients (Admin / Receptionist). password is optional: when omitted
 * the server generates a temporary one. Either way the patient must change it
 * at first login.
 */
const createPatient = Joi.object({
  full_name: fullName.required(),
  email: email.required(),
  phone: phone.required(),
  password,
  date_of_birth: dateOfBirth.required(),
  gender: gender.required(),
  blood_group: bloodGroup.required(),
  address: address.required(),
  emergency_contact_name: fullName.required(),
  emergency_contact_phone: phone.required(),
  ...lockedFields,
});

/**
 * allergies / medical_history: up to 50 items of 1-150 characters. Duplicates
 * are removed case-insensitively, keeping the first spelling. An array sent
 * replaces the stored one.
 */
const stringList = Joi.array()
  .items(Joi.string().trim().min(1).max(150))
  .max(50)
  .custom((value) => {
    const seen = new Set();
    return value.filter((item) => {
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

/** PUT /patients/:patientId: partial update of personal details. */
const updatePatient = Joi.object({
  allergies: stringList,
  medical_history: stringList,
  full_name: fullName,
  phone,
  date_of_birth: dateOfBirth,
  gender,
  blood_group: bloodGroup,
  address,
  emergency_contact_name: fullName,
  emergency_contact_phone: phone,
  email: Joi.any().forbidden(),
  password: Joi.any().forbidden(),
  ...lockedFields,
})
  .min(1)
  .messages({ 'object.min': 'Provide at least one field to update' });

const patientIdParams = Joi.object({ patientId: id.required() });

const listPatientsQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow(''),
  gender: Joi.string().valid(...GENDERS),
  is_active: Joi.boolean(),
  sort: Joi.string().valid('newest', 'oldest').default('newest'),
});

const patientAppointmentsQuery = Joi.object({
  ...paginationQuery,
  from_date: isoDate,
  to_date: isoDate,
  status: Joi.string().valid(...ALL_STATUSES),
}).custom((value, helpers) =>
  value.from_date && value.to_date && value.from_date > value.to_date
    ? helpers.message('from_date must be on or before to_date')
    : value
);

module.exports = {
  stringList,
  createPatient,
  updatePatient,
  patientIdParams,
  listPatientsQuery,
  patientAppointmentsQuery,
};
