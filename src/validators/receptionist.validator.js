'use strict';

const { Joi, email, phone, fullName, id, forbiddenRoleFields } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { receptionistFields, createReceptionist, updateStatus } = require('./admin.validator');

const receptionistIdParams = Joi.object({ receptionistId: id.required() });

const listReceptionistsQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow('').description('Name, email or phone'),
  is_active: Joi.boolean(),
  shift: Joi.string().trim().max(100).description('Exact shift (case-insensitive)'),
  sort: Joi.string().valid('newest', 'oldest', 'name').default('newest'),
});

/** PUT /receptionists/:id: partial update of account and work details. */
const updateReceptionist = Joi.object({
  full_name: fullName,
  email,
  phone,
  profile_image: Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(1000).allow(null),
  ...receptionistFields,
  password: Joi.any().forbidden(),
  ...forbiddenRoleFields,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

module.exports = {
  receptionistIdParams,
  listReceptionistsQuery,
  createReceptionist,
  updateReceptionist,
  updateReceptionistStatus: updateStatus,
};
