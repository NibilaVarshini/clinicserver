'use strict';

const patientService = require('../services/patient.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

const TEMP_PASSWORD_NOTE =
  'Share this temporary password securely. It is shown only once and must be changed at first login.';

async function createPatient(req, res) {
  const { user, patient_profile: patientProfile, temporaryPassword } = await patientService.createPatientByStaff(
    req.body
  );
  const data = { user, patient_profile: patientProfile };
  if (temporaryPassword) Object.assign(data, { temporary_password: temporaryPassword, note: TEMP_PASSWORD_NOTE });
  return sendSuccess(res, { statusCode: 201, message: 'Patient registered successfully', data });
}

async function listPatients(req, res) {
  const actor = await resolveActor(req.user);
  const data = await patientService.listPatients(actor, req.query);
  return sendSuccess(res, { message: 'Patients fetched successfully', data });
}

async function getMyProfile(req, res) {
  const actor = await resolveActor(req.user);
  const data = await patientService.getMyProfile(actor);
  return sendSuccess(res, { message: 'Patient profile fetched successfully', data });
}

async function getPatient(req, res) {
  const actor = await resolveActor(req.user);
  const data = await patientService.getPatient(actor, req.params.patientId);
  return sendSuccess(res, { message: 'Patient fetched successfully', data });
}

async function updatePatient(req, res) {
  const actor = await resolveActor(req.user);
  const data = await patientService.updatePatient(actor, req.params.patientId, req.body);
  return sendSuccess(res, { message: 'Patient updated successfully', data });
}

async function listPatientAppointments(req, res) {
  const actor = await resolveActor(req.user);
  const data = await patientService.listPatientAppointments(actor, req.params.patientId, req.query);
  return sendSuccess(res, { message: 'Appointments fetched successfully', data });
}

async function getLatestVitals(req, res) {
  const actor = await resolveActor(req.user);
  const data = await patientService.getLatestVitals(actor, req.params.patientId);
  return sendSuccess(res, { message: 'Latest vitals fetched successfully', data });
}

module.exports = {
  createPatient,
  listPatients,
  getMyProfile,
  getPatient,
  updatePatient,
  listPatientAppointments,
  getLatestVitals,
};
