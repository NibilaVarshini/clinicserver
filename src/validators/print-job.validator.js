'use strict';

const { Joi } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { PRINT_DOCUMENT_TYPE_IDS } = require('../config/billing');

const documentType = Joi.string().valid(...PRINT_DOCUMENT_TYPE_IDS);

const listPrintJobsQuery = Joi.object({
  ...paginationQuery,
  document_type: documentType,
});

const createPrintJob = Joi.object({
  document_type: documentType.required(),
  entity_label: Joi.string().trim().min(1).max(200).required().description('What was printed, e.g. a patient name'),
  reprint: Joi.boolean().default(false),
});

module.exports = { listPrintJobsQuery, createPrintJob };
