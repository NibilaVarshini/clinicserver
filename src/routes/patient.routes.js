'use strict';

const { Router } = require('express');
const controller = require('../controllers/patient.controller');
const schemas = require('../validators/patient.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');
const patientChartRoutes = require('./patient-chart.routes');

const { ADMIN, RECEPTIONIST, DOCTOR, PATIENT, NURSE } = ROLES;
const router = Router();

router.use(authenticateToken);

router.post(
  '/',
  authorizeActiveRole(ADMIN, RECEPTIONIST),
  validateRequest({ body: schemas.createPatient }),
  controller.createPatient
);
// A doctor gets only their own patients (scoped in the service). A nurse sees all, read-only.
router.get(
  '/',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, NURSE),
  validateRequest({ query: schemas.listPatientsQuery }),
  controller.listPatients
);

// Declared before /:patientId. The patient is taken from the token, never from the request.
router.get('/me', authorizeActiveRole(PATIENT), controller.getMyProfile);

// Doctors and patients are further restricted in the service (relationship / own record).
router.get(
  '/:patientId',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, NURSE, PATIENT),
  validateRequest({ params: schemas.patientIdParams }),
  controller.getPatient
);
// A doctor may edit only patients they have an appointment with (checked in the service).
router.put(
  '/:patientId',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, PATIENT),
  validateRequest({ params: schemas.patientIdParams, body: schemas.updatePatient }),
  controller.updatePatient
);
router.get(
  '/:patientId/appointments',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, PATIENT),
  validateRequest({ params: schemas.patientIdParams, query: schemas.patientAppointmentsQuery }),
  controller.listPatientAppointments
);

// Newest vitals (nurse or doctor). Clinical: receptionists are refused (403);
// a doctor's / patient's scope and the patient's completed-only rule are in the service.
router.get(
  '/:patientId/vitals/latest',
  authorizeActiveRole(ADMIN, DOCTOR, NURSE, PATIENT),
  validateRequest({ params: schemas.patientIdParams }),
  controller.getLatestVitals
);

// Patient chart (assessment, re-evaluations, follow-ups, notes, documents, medical info).
router.use('/:patientId', patientChartRoutes);

module.exports = router;
