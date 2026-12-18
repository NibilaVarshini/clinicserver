'use strict';

const settingsService = require('../services/settings.service');
const chargeService = require('../services/charge.service');
const paymentService = require('../services/payment.service');
const refundService = require('../services/refund.service');
const cashClosingService = require('../services/cash-closing.service');
const reportService = require('../services/report.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

// Settings
async function getPrintTemplate(req, res) {
  const data = await settingsService.getPrintTemplate();
  return sendSuccess(res, { message: 'Print template fetched successfully', data });
}

async function updatePrintTemplate(req, res) {
  const data = await settingsService.updatePrintTemplate(req.user.user_id, req.body);
  return sendSuccess(res, { message: 'Print template updated successfully', data });
}

// Charges
async function listCharges(req, res) {
  const data = await chargeService.listCharges(req.query);
  return sendSuccess(res, { message: 'Payment requests fetched successfully', data });
}

async function createCharge(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chargeService.createCharge(actor, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Payment request created successfully', data });
}

async function getCharge(req, res) {
  const data = await chargeService.getCharge(req.params.chargeId);
  return sendSuccess(res, { message: 'Payment request fetched successfully', data });
}

async function cancelCharge(req, res) {
  const data = await chargeService.cancelCharge(req.user.user_id, req.params.chargeId);
  return sendSuccess(res, { message: 'Payment request cancelled successfully', data });
}

// Payments
async function listPayments(req, res) {
  const data = await paymentService.listPayments(req.query);
  return sendSuccess(res, { message: 'Payments fetched successfully', data });
}

async function createPayment(req, res) {
  const data = await paymentService.createPayment(req.user, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Payment recorded successfully', data });
}

async function getPayment(req, res) {
  const data = await paymentService.getPayment(req.params.paymentId);
  return sendSuccess(res, { message: 'Payment fetched successfully', data });
}

async function addPrint(req, res) {
  const data = await paymentService.addPrint(req.user.user_id, req.params.paymentId, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Bill print recorded successfully', data });
}

// Refunds
async function listRefunds(req, res) {
  const data = await refundService.listRefunds(req.query);
  return sendSuccess(res, { message: 'Refunds fetched successfully', data });
}

async function createRefund(req, res) {
  const data = await refundService.createRefund(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Refund recorded successfully', data });
}

// Cash closing
async function getTodayClosing(req, res) {
  const data = await cashClosingService.getToday();
  return sendSuccess(res, { message: 'Cash closing fetched successfully', data });
}

async function closeCash(req, res) {
  const data = await cashClosingService.closeToday(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Cash closed successfully', data });
}

async function listClosings(req, res) {
  const data = await cashClosingService.listClosings(req.query);
  return sendSuccess(res, { message: 'Cash closings fetched successfully', data });
}

// Reports
async function getIncomeReport(req, res) {
  const data = await reportService.getIncomeReport(req.query);
  return sendSuccess(res, { message: 'Income report fetched successfully', data });
}

async function addIncome(req, res) {
  const data = await reportService.addIncome(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Income added successfully', data });
}

module.exports = {
  getPrintTemplate,
  updatePrintTemplate,
  listCharges,
  createCharge,
  getCharge,
  cancelCharge,
  listPayments,
  createPayment,
  getPayment,
  addPrint,
  listRefunds,
  createRefund,
  getTodayClosing,
  closeCash,
  listClosings,
  getIncomeReport,
  addIncome,
};
