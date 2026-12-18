'use strict';

const { Joi, id, isoDate, pastOrToday } = require('./common.validator');
const { PLAN_STATUSES } = require('../config/billing');

const planIdParams = Joi.object({ planId: id.required() });

const exercise = Joi.object({
  name: Joi.string().trim().min(1).max(150).required(),
  reps: Joi.string().trim().max(100).allow('', null),
  instructions: Joi.string().trim().max(500).allow('', null),
});

const listPlansQuery = Joi.object({
  patient_id: id,
  doctor_id: id,
  status: Joi.string().valid(...PLAN_STATUSES),
});

const title = Joi.string().trim().min(2).max(150);
const totalSessions = Joi.number().integer().min(1).max(500);
const optionalFields = {
  frequency: Joi.string().trim().max(100).allow('', null).description('e.g. 3 sessions / week'),
  exercises: Joi.array().items(exercise).max(50),
  notes: Joi.string().trim().max(1000).allow('', null),
};

const createPlan = Joi.object({
  patient_id: id.required(),
  doctor_id: id.description('Admins choose; a doctor creating a plan is always its doctor'),
  title: title.required(),
  start_date: isoDate.description("Defaults to today's clinic date"),
  total_sessions: totalSessions.required(),
  ...optionalFields,
});

const updatePlan = Joi.object({
  doctor_id: id.allow(null),
  title,
  start_date: isoDate,
  total_sessions: totalSessions,
  completed_sessions: Joi.number().integer().min(0).max(500),
  status: Joi.string().valid(...PLAN_STATUSES),
  ...optionalFields,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

const recordProgress = Joi.object({
  date: pastOrToday.description("Defaults to today's clinic date"),
  note: Joi.string().trim().max(500).allow('', null),
  pain_score: Joi.number().integer().min(0).max(10).allow(null),
});

module.exports = { planIdParams, listPlansQuery, createPlan, updatePlan, recordProgress };
