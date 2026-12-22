'use strict';

const { Joi, isoDate, time, id } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { ALL_STATUSES } = require('../config/appointment-status');
const { vitals } = require('./consultation.validator');

const dateRange = (schema) =>
  schema.custom((value, helpers) =>
    value.from_date && value.to_date && value.from_date > value.to_date
      ? helpers.message('from_date must be on or before to_date')
      : value
  );

const appointmentIdParams = Joi.object({ appointmentId: id.required() });

/**
 * POST /appointments. For a Patient, patient_id is ignored (taken from the
 * token); Admin / Receptionist must send it. end_time defaults to
 * start_time + APPOINTMENT_SLOT_MINUTES.
 *
 * walk_in (staff only): book at the current clinic date and time and check
 * the patient in; appointment_date / start_time / end_time are then not needed.
 */
const requiredUnlessWalkIn = (schema) =>
  schema.when('walk_in', { is: true, then: Joi.optional(), otherwise: Joi.required() });

const bookAppointment = Joi.object({
  patient_id: id,
  doctor_id: id.required(),
  walk_in: Joi.boolean(),
  appointment_date: requiredUnlessWalkIn(isoDate),
  start_time: requiredUnlessWalkIn(time),
  end_time: time,
  appointment_reason: Joi.string().trim().max(1000).allow(''),
  appointment_type: Joi.string().trim().max(50).allow(''),
});

const listAppointmentsQuery = dateRange(
  Joi.object({
    ...paginationQuery,
    patient_id: id,
    doctor_id: id,
    appointment_date: isoDate,
    from_date: isoDate,
    to_date: isoDate,
    status: Joi.string().valid(...ALL_STATUSES),
    appointment_type: Joi.string().trim().max(50),
    sort: Joi.string().valid('asc', 'desc').default('desc'),
  })
);

const myAppointmentsQuery = dateRange(
  Joi.object({
    ...paginationQuery,
    period: Joi.string().valid('upcoming', 'past', 'today'),
    status: Joi.string().valid(...ALL_STATUSES),
    from_date: isoDate,
    to_date: isoDate,
  })
);

const todayQuery = Joi.object({
  status: Joi.string().valid(...ALL_STATUSES),
  doctor_id: id.description('Admin / Receptionist only'),
});

/** GET /appointments/queue: a doctor gets their own queue; staff and nurses name the doctor. */
const queueQuery = Joi.object({
  doctor_id: id.description('Required for Admin / Receptionist / Nurse; ignored for a Doctor'),
});

const calendarQuery = dateRange(
  Joi.object({
    from_date: isoDate.required(),
    to_date: isoDate.required(),
    doctor_id: id.description('Admin / Receptionist only'),
    status: Joi.string().valid(...ALL_STATUSES),
    include_cancelled: Joi.boolean().default(false),
  })
);

const rescheduleAppointment = Joi.object({
  appointment_date: isoDate.required(),
  start_time: time.required(),
  end_time: time,
  reason: Joi.string().trim().max(500).allow(''),
});

const cancelAppointment = Joi.object({
  cancellation_reason: Joi.string().trim().min(3).max(500).required(),
});

const updateStatus = Joi.object({
  status: Joi.string()
    .valid(...ALL_STATUSES)
    .required(),
  remarks: Joi.string().trim().max(500).allow(''),
});

/** PUT /appointments/:id/vitals: the consultation vitals rules, at least one field. */
const appointmentVitals = vitals.min(1).messages({ 'object.min': 'Send at least one vital' });

module.exports = {
  appointmentIdParams,
  appointmentVitals,
  bookAppointment,
  listAppointmentsQuery,
  myAppointmentsQuery,
  todayQuery,
  queueQuery,
  calendarQuery,
  rescheduleAppointment,
  cancelAppointment,
  updateStatus,
};
