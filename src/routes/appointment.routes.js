'use strict';

const { Router } = require('express');
const controller = require('../controllers/appointment.controller');
const schemas = require('../validators/appointment.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, RECEPTIONIST, DOCTOR, PATIENT } = ROLES;
const params = { params: schemas.appointmentIdParams };
const router = Router();

router.use(authenticateToken);

router.post(
  '/',
  authorizeActiveRole(PATIENT, RECEPTIONIST, ADMIN),
  validateRequest({ body: schemas.bookAppointment }),
  controller.bookAppointment
);
router.get(
  '/',
  authorizeActiveRole(ADMIN, RECEPTIONIST),
  validateRequest({ query: schemas.listAppointmentsQuery }),
  controller.listAppointments
);

// Fixed paths must be declared before /:appointmentId.
router.get(
  '/my-appointments',
  authorizeActiveRole(PATIENT, DOCTOR),
  validateRequest({ query: schemas.myAppointmentsQuery }),
  controller.myAppointments
);
router.get(
  '/today',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR),
  validateRequest({ query: schemas.todayQuery }),
  controller.todayAppointments
);
router.get(
  '/calendar',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, PATIENT),
  validateRequest({ query: schemas.calendarQuery }),
  controller.calendar
);

// Record-level scope (own patient / assigned doctor) is enforced in the service.
router.get(
  '/:appointmentId',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, PATIENT),
  validateRequest(params),
  controller.getAppointment
);
router.patch(
  '/:appointmentId/reschedule',
  authorizeActiveRole(ADMIN, RECEPTIONIST, PATIENT),
  validateRequest({ ...params, body: schemas.rescheduleAppointment }),
  controller.rescheduleAppointment
);
router.patch(
  '/:appointmentId/cancel',
  authorizeActiveRole(ADMIN, RECEPTIONIST, PATIENT),
  validateRequest({ ...params, body: schemas.cancelAppointment }),
  controller.cancelAppointment
);
router.patch(
  '/:appointmentId/status',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR),
  validateRequest({ ...params, body: schemas.updateStatus }),
  controller.updateStatus
);

module.exports = router;
