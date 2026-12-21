'use strict';

const { Joi, id, isoDate, pastOrToday, money } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const {
  PAYMENT_MODES,
  VISIT_TYPES,
  PAYMENT_SOURCES,
  CHARGE_STATUSES,
  PAYMENT_ITEM_TYPES,
  MAX_PAYMENT_ITEMS,
} = require('../config/billing');

/** from_date / to_date query pair: from <= to. */
const dateRange = (schema) =>
  schema.custom((value, helpers) =>
    value.from_date && value.to_date && value.from_date > value.to_date
      ? helpers.message('from_date must be on or before to_date')
      : value
  );

const optionalText = (max) => Joi.string().trim().max(max).allow('', null);
const mode = Joi.string().valid(...PAYMENT_MODES);
const positiveAmount = money.greater(0);

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const updatePrintTemplate = Joi.object({
  clinic_name: Joi.string().trim().min(2).max(150),
  tagline: optionalText(200),
  address: optionalText(500),
  phone: optionalText(30),
  email: optionalText(150),
  registration: optionalText(100),
  gstin: optionalText(20),
  footer_note: optionalText(500),
  gst_rate: Joi.number().min(0).max(0.5).precision(4),
  registration_fee: money.min(0),
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

// ---------------------------------------------------------------------------
// Charges (payment requests / dues)
// ---------------------------------------------------------------------------

const chargeIdParams = Joi.object({ chargeId: id.required() });

const listChargesQuery = Joi.object({
  ...paginationQuery,
  patient_id: id,
  doctor_id: id,
  status: Joi.string().valid(...CHARGE_STATUSES),
});

const createCharge = Joi.object({
  patient_id: id.required(),
  doctor_id: id.allow(null),
  treatment: Joi.string().trim().min(2).max(200).required(),
  amount: positiveAmount.required(),
  note: optionalText(1000),
});

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

const paymentIdParams = Joi.object({ paymentId: id.required() });

const listPaymentsQuery = dateRange(
  Joi.object({
    ...paginationQuery,
    date: isoDate.description('Collected on this clinic date'),
    from_date: isoDate,
    to_date: isoDate,
    mode,
    patient_id: id,
    source: Joi.string().valid(...PAYMENT_SOURCES),
    search: Joi.string().trim().max(100).allow('').description('Patient name or code, or bill number'),
  })
);

/**
 * One bill line. With medicine_id the description is taken from the
 * catalogue; otherwise description is required. The server works out
 * amount = quantity x unit_price.
 */
const paymentItem = Joi.object({
  item_type: Joi.string().valid(...PAYMENT_ITEM_TYPES).required(),
  description: Joi.string().trim().min(1).max(200),
  medicine_id: id,
  quantity: Joi.number().greater(0).max(99999999.99).precision(2).default(1),
  unit_price: money.min(0).required(),
})
  .or('description', 'medicine_id')
  .messages({ 'object.missing': 'Each item needs a description or a medicine_id' });

const createPayment = Joi.object({
  patient_id: id,
  appointment_id: id,
  patient_name: Joi.string().trim().min(1).max(150),
  doctor_id: id.allow(null),
  visit_type: Joi.string().valid(...VISIT_TYPES),
  charge_type: optionalText(100),
  fee: money.min(0),
  apply_gst: Joi.boolean(),
  mode: mode.required(),
  reference: optionalText(100),
  upi_mobile: optionalText(20),
  note: optionalText(1000),
  charge_id: id,
  items: Joi.array().items(paymentItem).min(1).max(MAX_PAYMENT_ITEMS),
  patient_details: Joi.object({
    gender: optionalText(20),
    age: Joi.alternatives(Joi.number().integer().min(0).max(150), optionalText(10)),
    address: optionalText(500),
  }),
}).custom((value, helpers) => {
  if (!value.patient_id && !value.charge_id && !value.patient_name) {
    return helpers.message('patient_name is required when patient_id is not given');
  }
  if (value.items && value.charge_id) return helpers.message('Send either items or charge_id, not both');
  if (value.fee === undefined && !value.charge_id && !value.items) return helpers.message('fee or items is required');
  return value;
});

const addPrint = Joi.object({ reprint: Joi.boolean() });

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

const listRefundsQuery = dateRange(
  Joi.object({ ...paginationQuery, from_date: isoDate, to_date: isoDate, payment_id: id })
);

const createRefund = Joi.object({
  payment_id: id,
  patient_name: Joi.string().trim().min(1).max(150),
  amount: positiveAmount.required(),
  reason: Joi.string().trim().min(2).max(500).required(),
  mode,
}).custom((value, helpers) =>
  !value.payment_id && !value.patient_name
    ? helpers.message('patient_name is required when payment_id is not given')
    : value
);

// ---------------------------------------------------------------------------
// Cash closing
// ---------------------------------------------------------------------------

const listClosingsQuery = Joi.object({ ...paginationQuery });

const closeCash = Joi.object({
  counted_cash: money.min(0).required(),
  notes: optionalText(1000),
});

// ---------------------------------------------------------------------------
// Income report
// ---------------------------------------------------------------------------

const incomeReportQuery = Joi.object({ months: Joi.number().integer().min(1).max(24).default(6) });

const addIncome = Joi.object({
  label: Joi.string().trim().min(2).max(150).required(),
  amount: positiveAmount.required(),
  income_date: pastOrToday.description("Defaults to today's clinic date"),
});

module.exports = {
  updatePrintTemplate,
  chargeIdParams,
  listChargesQuery,
  createCharge,
  paymentIdParams,
  listPaymentsQuery,
  createPayment,
  addPrint,
  listRefundsQuery,
  createRefund,
  listClosingsQuery,
  closeCash,
  incomeReportQuery,
  addIncome,
};
