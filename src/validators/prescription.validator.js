'use strict';

const { Joi, isoDate, id } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');

const MAX_ITEMS = 30;

const dateRange = (schema) =>
  schema.custom((value, helpers) =>
    value.from_date && value.to_date && value.from_date > value.to_date
      ? helpers.message('from_date must be on or before to_date')
      : value
  );

const prescriptionIdParams = Joi.object({ prescriptionId: id.required() });

/**
 * One medicine line. With medicine_id the name is taken from the catalogue
 * (any medicine_name sent is ignored); without it medicine_name is required.
 */
const item = Joi.object({
  medicine_id: id,
  medicine_name: Joi.string().trim().min(2).max(150),
  dosage: Joi.string().trim().min(1).max(100).required(),
  frequency: Joi.string().trim().min(1).max(100).required(),
  duration: Joi.string().trim().min(1).max(100).required(),
  instructions: Joi.string().trim().max(500).allow('', null),
})
  .or('medicine_id', 'medicine_name')
  .messages({ 'object.missing': 'Each item needs a medicine_id or a medicine_name' });

const items = Joi.array().items(item).min(1).max(MAX_ITEMS);
const generalInstructions = Joi.string().trim().max(2000).allow('', null);

const createPrescription = Joi.object({
  consultation_id: id.required(),
  items: items.required(),
  general_instructions: generalInstructions,
});

/**
 * PUT /prescriptions/:id. `items`, when sent, replaces every item.
 * revision_reason is required once the consultation is Completed (checked in the service).
 */
const updatePrescription = Joi.object({
  items,
  general_instructions: generalInstructions,
  revision_reason: Joi.string().trim().min(3).max(500),
})
  .or('items', 'general_instructions')
  .messages({ 'object.missing': 'Send items and/or general_instructions' });

const listPrescriptionsQuery = dateRange(
  Joi.object({
    ...paginationQuery,
    patient_id: id,
    doctor_id: id,
    consultation_id: id,
    appointment_id: id,
    from_date: isoDate.description('Prescribed on or after'),
    to_date: isoDate.description('Prescribed on or before'),
    sort: Joi.string().valid('asc', 'desc').default('desc'),
  })
);

module.exports = {
  MAX_ITEMS,
  prescriptionIdParams,
  createPrescription,
  updatePrescription,
  listPrescriptionsQuery,
};
