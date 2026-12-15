'use strict';

const prescriptionService = require('../services/prescription.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

async function createPrescription(req, res) {
  const actor = await resolveActor(req.user);
  const data = await prescriptionService.createPrescription(actor, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Prescription created successfully', data });
}

async function listPrescriptions(req, res) {
  const actor = await resolveActor(req.user);
  const data = await prescriptionService.listPrescriptions(actor, req.query);
  return sendSuccess(res, { message: 'Prescriptions fetched successfully', data });
}

async function getPrescription(req, res) {
  const actor = await resolveActor(req.user);
  const data = await prescriptionService.getPrescriptionDetails(actor, req.params.prescriptionId);
  return sendSuccess(res, { message: 'Prescription fetched successfully', data });
}

async function updatePrescription(req, res) {
  const actor = await resolveActor(req.user);
  const data = await prescriptionService.updatePrescription(actor, req.params.prescriptionId, req.body);
  return sendSuccess(res, { message: 'Prescription updated successfully', data });
}

async function getPrescriptionHistory(req, res) {
  const actor = await resolveActor(req.user);
  const data = await prescriptionService.getPrescriptionHistory(actor, req.params.prescriptionId);
  return sendSuccess(res, { message: 'Prescription history fetched successfully', data });
}

module.exports = {
  createPrescription,
  listPrescriptions,
  getPrescription,
  updatePrescription,
  getPrescriptionHistory,
};
