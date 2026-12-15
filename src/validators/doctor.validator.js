'use strict';

const { Joi, isoDate, time, id, email, phone, fullName, forbiddenRoleFields } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { doctorFields, createDoctor, updateStatus } = require('./admin.validator');

const doctorIdParams = Joi.object({ doctorId: id.required() });

const listDoctorsQuery = Joi.object({
  search: Joi.string().trim().max(100).allow(''),
  specialization: Joi.string().trim().max(150).allow(''),
});

/** GET /doctors/manage (Admin): paginated, includes inactive doctors. */
const listDoctorsAdminQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow('').description('Name, email, phone, specialization or registration number'),
  is_active: Joi.boolean(),
  specialization: Joi.string().trim().max(150).allow(''),
  sort: Joi.string().valid('newest', 'oldest', 'name').default('newest'),
});

/** PUT /doctors/:doctorId: partial update of account and professional details. */
const updateDoctor = Joi.object({
  full_name: fullName,
  email,
  phone,
  profile_image: Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(1000).allow(null),
  ...doctorFields,
  password: Joi.any().forbidden(),
  ...forbiddenRoleFields,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

const availableSlotsQuery = Joi.object({
  date: isoDate.required(),
});

const availabilityEntry = Joi.object({
  day_of_week: Joi.number().integer().min(0).max(6).required().description('0 = Sunday ... 6 = Saturday'),
  start_time: time.required(),
  end_time: time.required(),
  is_available: Joi.boolean().default(true),
}).custom((value, helpers) =>
  value.start_time < value.end_time ? value : helpers.message('end_time must be after start_time')
);

/** PUT /doctors/:doctorId/availability: the full weekly schedule (an empty list clears it). */
const replaceAvailability = Joi.object({
  availability: Joi.array().items(availabilityEntry).max(70).required(),
});

const holidayIdParams = Joi.object({ holidayId: id.required() });

const listHolidaysQuery = Joi.object({
  from_date: isoDate,
  to_date: isoDate,
}).custom((value, helpers) =>
  value.from_date && value.to_date && value.from_date > value.to_date
    ? helpers.message('from_date must be on or before to_date')
    : value
);

const createHoliday = Joi.object({
  holiday_date: isoDate.required(),
  description: Joi.string().trim().max(255).allow(''),
});

module.exports = {
  doctorIdParams,
  listDoctorsQuery,
  listDoctorsAdminQuery,
  createDoctor,
  updateDoctor,
  updateDoctorStatus: updateStatus,
  availableSlotsQuery,
  replaceAvailability,
  holidayIdParams,
  listHolidaysQuery,
  createHoliday,
};
