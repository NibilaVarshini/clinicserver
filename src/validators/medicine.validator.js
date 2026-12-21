'use strict';

const { Joi, id, money } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');

const medicineIdParams = Joi.object({ medicineId: id.required() });

const medicineName = Joi.string().trim().min(2).max(150);
const medicineType = Joi.string().trim().max(50).allow('', null);
const category = Joi.string().trim().max(100).allow('', null);
const description = Joi.string().trim().max(1000).allow('', null);
/** Catalogue price per unit, used to fill in bills; null = not priced. */
const price = money.min(0).allow(null);

const listMedicinesQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow(''),
  medicine_type: Joi.string().trim().max(50),
  category: Joi.string().trim().max(100),
  include_inactive: Joi.boolean().default(false).description('Admin only; ignored for other roles'),
});

const createMedicine = Joi.object({
  medicine_name: medicineName.required(),
  medicine_type: medicineType,
  category,
  description,
  price,
});

const updateMedicine = Joi.object({
  medicine_name: medicineName,
  medicine_type: medicineType,
  category,
  description,
  price,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

const updateMedicineStatus = Joi.object({ is_active: Joi.boolean().required() });

module.exports = {
  medicineIdParams,
  listMedicinesQuery,
  createMedicine,
  updateMedicine,
  updateMedicineStatus,
};
