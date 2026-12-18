'use strict';

const { Joi, isoDate, id } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const {
  ALL_CONSULTATION_STATUSES,
  EDITABLE_CONSULTATION_STATUSES,
  CONSULTATION_STATUS,
} = require('../config/consultation-status');

const dateRange = (schema) =>
  schema.custom((value, helpers) =>
    value.from_date && value.to_date && value.from_date > value.to_date
      ? helpers.message('from_date must be on or before to_date')
      : value
  );

const consultationIdParams = Joi.object({ consultationId: id.required() });

const text = (max) => Joi.string().trim().max(max).allow('', null);

/** Symptoms are stored one per line, so a symptom may not contain a line break. */
const symptom = Joi.string()
  .trim()
  .replace(/[\r\n]+/g, ' ')
  .min(1)
  .max(200);

const symptomList = Joi.array().items(symptom).max(30);

/** An array of symptoms, or one string with one symptom per line. null clears them. */
const symptoms = Joi.alternatives()
  .try(
    symptomList,
    Joi.string()
      .allow('')
      .custom((value, helpers) => {
        const lines = value
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        const { value: list, error } = symptomList.validate(lines);
        return error ? helpers.message(error.message) : list;
      })
  )
  .allow(null);

const mobilityAssessment = Joi.object({
  range_of_motion: text(500),
  gait: text(500),
  strength: text(500),
  posture: text(500),
  special_tests: text(1000),
  notes: text(1000),
})
  .allow(null)
  .description('Physiotherapy assessment; any keys may be omitted');

const vitals = Joi.object({
  blood_pressure: Joi.string()
    .trim()
    .pattern(/^\d{2,3}\/\d{2,3}$/)
    .allow('', null)
    .messages({ 'string.pattern.base': 'blood_pressure must look like 120/80' }),
  pulse_rate: Joi.number().min(20).max(250).allow(null).description('beats per minute'),
  temperature: Joi.number().min(30).max(45).allow(null).description('°C'),
  weight: Joi.number().min(0.5).max(500).allow(null).description('kg'),
  height: Joi.number().min(20).max(272).allow(null).description('cm'),
  pain_level: Joi.number().integer().min(0).max(10).allow(null).description('0 (none) – 10 (worst)'),
}).min(1);

const clinicalFields = {
  chief_complaint: text(2000),
  symptoms,
  diagnosis: text(2000),
  observations: text(4000),
  doctor_notes: text(4000),
  treatment_recommendations: text(4000),
  mobility_assessment: mobilityAssessment,
  vitals,
};

/** POST /consultations. patient_id and doctor_id are always taken from the appointment. */
const createConsultation = Joi.object({
  appointment_id: id.required(),
  ...clinicalFields,
  status: Joi.string()
    .valid(...EDITABLE_CONSULTATION_STATUSES)
    .default(CONSULTATION_STATUS.IN_PROGRESS),
});

/**
 * PUT /consultations/:id: partial update. revision_reason is required once
 * the consultation is Completed (checked in the service, which knows the status).
 */
const updateConsultation = Joi.object({
  ...clinicalFields,
  status: Joi.string().valid(...EDITABLE_CONSULTATION_STATUSES),
  revision_reason: Joi.string().trim().min(3).max(500),
})
  .or(...Object.keys(clinicalFields), 'status')
  .messages({ 'object.missing': 'Send at least one field to update' });

const listConsultationsQuery = dateRange(
  Joi.object({
    ...paginationQuery,
    patient_id: id,
    doctor_id: id,
    appointment_id: id,
    status: Joi.string().valid(...ALL_CONSULTATION_STATUSES),
    from_date: isoDate.description('Appointment date on or after'),
    to_date: isoDate.description('Appointment date on or before'),
    sort: Joi.string().valid('asc', 'desc').default('desc'),
  })
);

module.exports = {
  vitals,
  consultationIdParams,
  createConsultation,
  updateConsultation,
  listConsultationsQuery,
};
