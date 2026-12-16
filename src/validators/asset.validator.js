'use strict';

const { Joi, id, isoDate, pastOrToday, money } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { ASSET_CATEGORIES, ASSET_STATUS, ALL_ASSET_STATUSES, PAYMENT_MODES } = require('../config/asset-expense');

const assetIdParams = Joi.object({ assetId: id.required() });

const text = (max) => Joi.string().trim().max(max).allow('', null);

const name = Joi.string().trim().min(2).max(150);
const category = Joi.string().valid(...ASSET_CATEGORIES);
const status = Joi.string().valid(...ALL_ASSET_STATUSES);
const quantity = Joi.number().integer().min(1).max(10000);
const cost = money.min(0);
const intervalDays = Joi.number().integer().min(1).max(3650);

/** Optional fields without a default; null or '' clears them on update. */
const optionalFields = {
  location: text(150),
  purchase_date: pastOrToday.allow('', null),
  warranty_until: isoDate.allow('', null).description('Not before purchase_date'),
  next_maintenance_date: isoDate.allow('', null).description('Not before purchase_date'),
  linked_equipment_id: text(100),
  notes: text(1000),
};

const listAssetsQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow('').description('Name, category or location'),
  category,
  status,
  maintenance_due: Joi.boolean().description('true = next maintenance within the next 7 days, today included'),
  sort: Joi.string().valid('name', 'newest', 'next_maintenance').default('name'),
});

const createAsset = Joi.object({
  name: name.required(),
  category: category.required(),
  quantity: quantity.default(1),
  cost: cost.default(0),
  status: status.default(ASSET_STATUS.ACTIVE),
  maintenance_interval_days: intervalDays.default(90),
  ...optionalFields,
});

const updateAsset = Joi.object({
  name,
  category,
  quantity,
  cost,
  status,
  maintenance_interval_days: intervalDays,
  ...optionalFields,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

const updateAssetStatus = Joi.object({ status: status.required() });

const maintenanceDone = Joi.object({ date: pastOrToday.description("Defaults to today's clinic date") });

const createRepair = Joi.object({
  repair_date: pastOrToday.description("Defaults to today's clinic date"),
  cost: cost.required().description('0 (e.g. under warranty) creates no expense'),
  vendor: text(150),
  note: text(1000),
  payment_mode: Joi.string()
    .valid(...PAYMENT_MODES)
    .default('Cash'),
  has_bill: Joi.boolean().default(false),
  mark_active: Joi.boolean().default(false),
});

module.exports = {
  assetIdParams,
  listAssetsQuery,
  createAsset,
  updateAsset,
  updateAssetStatus,
  maintenanceDone,
  createRepair,
};
