'use strict';

const { Joi, id } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { AUDIT_TYPES } = require('../config/billing');

const accessLogsQuery = Joi.object({
  limit: Joi.number().integer().min(1).max(200).default(50),
  type: Joi.string().valid(...AUDIT_TYPES),
});

const patientsOverviewQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow('').description('Name, patient code or phone'),
});

const patientIdParams = Joi.object({ patientId: id.required() });

module.exports = { accessLogsQuery, patientsOverviewQuery, patientIdParams };
