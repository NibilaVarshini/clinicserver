'use strict';

const appointmentService = require('../services/appointment.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

async function bookAppointment(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.bookAppointment(actor, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Appointment booked successfully', data });
}

async function listAppointments(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.listAppointments(actor, req.query);
  return sendSuccess(res, { message: 'Appointments fetched successfully', data });
}

async function myAppointments(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.listAppointments(actor, req.query);
  return sendSuccess(res, { message: 'Appointments fetched successfully', data });
}

async function todayAppointments(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.listToday(actor, req.query);
  return sendSuccess(res, { message: "Today's appointments fetched successfully", data });
}

async function queue(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.getQueue(actor, req.query);
  return sendSuccess(res, { message: 'Queue fetched successfully', data });
}

async function calendar(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.getCalendar(actor, req.query);
  return sendSuccess(res, { message: 'Appointment calendar fetched successfully', data });
}

async function getAppointment(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.getAppointmentDetails(actor, req.params.appointmentId);
  return sendSuccess(res, { message: 'Appointment fetched successfully', data });
}

async function rescheduleAppointment(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.rescheduleAppointment(actor, req.params.appointmentId, req.body);
  return sendSuccess(res, { message: 'Appointment rescheduled successfully', data });
}

async function cancelAppointment(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.cancelAppointment(actor, req.params.appointmentId, req.body);
  return sendSuccess(res, { message: 'Appointment cancelled successfully', data });
}

async function updateStatus(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.updateStatus(actor, req.params.appointmentId, req.body);
  return sendSuccess(res, { message: `Appointment status updated to ${data.status}`, data });
}

async function recordVitals(req, res) {
  const actor = await resolveActor(req.user);
  const data = await appointmentService.recordVitals(actor, req.params.appointmentId, req.body);
  return sendSuccess(res, { message: 'Vitals recorded successfully', data });
}

module.exports = {
  recordVitals,
  bookAppointment,
  listAppointments,
  myAppointments,
  todayAppointments,
  queue,
  calendar,
  getAppointment,
  rescheduleAppointment,
  cancelAppointment,
  updateStatus,
};
