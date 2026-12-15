'use strict';

const consultationService = require('../services/consultation.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

async function createConsultation(req, res) {
  const actor = await resolveActor(req.user);
  const data = await consultationService.createConsultation(actor, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Consultation created successfully', data });
}

async function listConsultations(req, res) {
  const actor = await resolveActor(req.user);
  const data = await consultationService.listConsultations(actor, req.query);
  return sendSuccess(res, { message: 'Consultations fetched successfully', data });
}

async function getConsultation(req, res) {
  const actor = await resolveActor(req.user);
  const data = await consultationService.getConsultationDetails(actor, req.params.consultationId);
  return sendSuccess(res, { message: 'Consultation fetched successfully', data });
}

async function updateConsultation(req, res) {
  const actor = await resolveActor(req.user);
  const data = await consultationService.updateConsultation(actor, req.params.consultationId, req.body);
  return sendSuccess(res, { message: 'Consultation updated successfully', data });
}

async function completeConsultation(req, res) {
  const actor = await resolveActor(req.user);
  const data = await consultationService.completeConsultation(actor, req.params.consultationId);
  return sendSuccess(res, { message: 'Consultation completed successfully', data });
}

async function getConsultationHistory(req, res) {
  const actor = await resolveActor(req.user);
  const data = await consultationService.getConsultationHistory(actor, req.params.consultationId);
  return sendSuccess(res, { message: 'Consultation history fetched successfully', data });
}

module.exports = {
  createConsultation,
  listConsultations,
  getConsultation,
  updateConsultation,
  completeConsultation,
  getConsultationHistory,
};
