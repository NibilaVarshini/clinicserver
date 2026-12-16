'use strict';

const doctorService = require('../services/doctor.service');
const appointmentService = require('../services/appointment.service');
const { resolveActor } = require('../services/actor.service');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { sendSuccess } = require('../utils/response.util');
const { TEMP_PASSWORD_NOTE } = require('./receptionist.controller');

async function listDoctors(req, res) {
  const doctors = await doctorService.listDoctors(req.query);
  return sendSuccess(res, { message: 'Doctors fetched successfully', data: { doctors } });
}

async function createDoctor(req, res) {
  const { doctor, temporaryPassword } = await doctorService.createDoctor(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Doctor account created successfully',
    data: { doctor, temporary_password: temporaryPassword, note: TEMP_PASSWORD_NOTE },
  });
}

async function listDoctorsAdmin(req, res) {
  const data = await doctorService.listDoctorsAdmin(req.query);
  return sendSuccess(res, { message: 'Doctors fetched successfully', data });
}

async function getDoctor(req, res) {
  const data = await doctorService.getDoctorForViewer(req.params.doctorId, req.user.active_role);
  return sendSuccess(res, { message: 'Doctor fetched successfully', data });
}

async function updateDoctor(req, res) {
  const data = await doctorService.updateDoctor(req.params.doctorId, req.body);
  return sendSuccess(res, { message: 'Doctor updated successfully', data });
}

async function setDoctorStatus(req, res) {
  const data = await doctorService.setDoctorStatus(req.user.user_id, req.params.doctorId, req.body.is_active);
  return sendSuccess(res, {
    message: data.is_active ? 'Doctor activated successfully' : 'Doctor deactivated successfully',
    data,
  });
}

async function getAvailability(req, res) {
  const data = await doctorService.getAvailability(req.params.doctorId);
  return sendSuccess(res, { message: 'Doctor availability fetched successfully', data });
}

async function replaceAvailability(req, res) {
  // A doctor may only replace their own schedule. Out of scope is 404, as elsewhere.
  const actor = await resolveActor(req.user);
  if (actor.role === ROLES.DOCTOR && Number(req.params.doctorId) !== Number(actor.doctorId)) {
    throw AppError.notFound('Doctor not found');
  }
  const data = await doctorService.replaceAvailability(req.params.doctorId, req.body.availability);
  return sendSuccess(res, { message: 'Doctor availability updated successfully', data });
}

async function getAvailableSlots(req, res) {
  const data = await appointmentService.computeSlots(req.params.doctorId, req.query.date);
  return sendSuccess(res, { message: 'Available slots fetched successfully', data });
}

async function listHolidays(req, res) {
  const data = await doctorService.listHolidays(req.query);
  return sendSuccess(res, { message: 'Clinic holidays fetched successfully', data });
}

async function createHoliday(req, res) {
  const data = await doctorService.createHoliday(req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Clinic holiday added successfully', data });
}

async function deleteHoliday(req, res) {
  await doctorService.deleteHoliday(req.params.holidayId);
  return sendSuccess(res, { message: 'Clinic holiday removed successfully', data: {} });
}

module.exports = {
  listDoctors,
  createDoctor,
  listDoctorsAdmin,
  getDoctor,
  updateDoctor,
  setDoctorStatus,
  getAvailability,
  replaceAvailability,
  getAvailableSlots,
  listHolidays,
  createHoliday,
  deleteHoliday,
};
