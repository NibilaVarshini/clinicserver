'use strict';

const chartService = require('../services/patient-chart.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

async function getChart(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.getChart(actor, req.params.patientId);
  return sendSuccess(res, { message: 'Patient chart fetched successfully', data });
}

async function updateAssessment(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.updateAssessment(actor, req.params.patientId, req.body);
  return sendSuccess(res, { message: 'Assessment saved successfully', data });
}

async function createReevaluation(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.createReevaluation(actor, req.params.patientId, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Re-evaluation added successfully', data });
}

async function updateReevaluation(req, res) {
  const actor = await resolveActor(req.user);
  const { patientId, reevaluationId } = req.params;
  const data = await chartService.updateReevaluation(actor, patientId, reevaluationId, req.body);
  return sendSuccess(res, { message: 'Re-evaluation updated successfully', data });
}

async function deleteReevaluation(req, res) {
  const actor = await resolveActor(req.user);
  await chartService.deleteReevaluation(actor, req.params.patientId, req.params.reevaluationId);
  return sendSuccess(res, { message: 'Re-evaluation deleted successfully', data: {} });
}

async function createFollowUp(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.createFollowUp(actor, req.params.patientId, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Follow-up added successfully', data });
}

async function updateFollowUp(req, res) {
  const actor = await resolveActor(req.user);
  const { patientId, followUpId } = req.params;
  const data = await chartService.updateFollowUp(actor, patientId, followUpId, req.body);
  return sendSuccess(res, { message: 'Follow-up updated successfully', data });
}

async function deleteFollowUp(req, res) {
  const actor = await resolveActor(req.user);
  await chartService.deleteFollowUp(actor, req.params.patientId, req.params.followUpId);
  return sendSuccess(res, { message: 'Follow-up deleted successfully', data: {} });
}

async function createNote(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.createNote(actor, req.params.patientId, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Note added successfully', data });
}

async function updateNote(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.updateNote(actor, req.params.patientId, req.params.noteId, req.body);
  return sendSuccess(res, { message: 'Note updated successfully', data });
}

async function deleteNote(req, res) {
  const actor = await resolveActor(req.user);
  await chartService.deleteNote(actor, req.params.patientId, req.params.noteId);
  return sendSuccess(res, { message: 'Note deleted successfully', data: {} });
}

async function uploadDocument(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.uploadDocument(actor, req.params.patientId, req.body, req.file);
  return sendSuccess(res, { statusCode: 201, message: 'Document uploaded successfully', data });
}

/** Streams the file bytes (not the JSON envelope). */
async function getDocumentFile(req, res) {
  const actor = await resolveActor(req.user);
  await chartService.streamDocument(actor, req.params.patientId, req.params.documentId, res);
}

async function renameDocument(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.renameDocument(actor, req.params.patientId, req.params.documentId, req.body);
  return sendSuccess(res, { message: 'Document renamed successfully', data });
}

async function deleteDocument(req, res) {
  const actor = await resolveActor(req.user);
  await chartService.deleteDocument(actor, req.params.patientId, req.params.documentId);
  return sendSuccess(res, { message: 'Document deleted successfully', data: {} });
}

async function updateMedicalInfo(req, res) {
  const actor = await resolveActor(req.user);
  const data = await chartService.updateMedicalInfo(actor, req.params.patientId, req.body);
  return sendSuccess(res, { message: 'Medical information updated successfully', data });
}

module.exports = {
  getChart,
  updateAssessment,
  createReevaluation,
  updateReevaluation,
  deleteReevaluation,
  createFollowUp,
  updateFollowUp,
  deleteFollowUp,
  createNote,
  updateNote,
  deleteNote,
  uploadDocument,
  getDocumentFile,
  renameDocument,
  deleteDocument,
  updateMedicalInfo,
};
