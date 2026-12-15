'use strict';

const { Router } = require('express');
const controller = require('../controllers/patient.controller');
const schemas = require('../validators/patient.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, RECEPTIONIST, DOCTOR, PATIENT } = ROLES;
const router = Router();

router.use(authenticateToken);

router.post(
  '/',
  authorizeActiveRole(ADMIN, RECEPTIONIST),
  validateRequest({ body: schemas.createPatient }),
  controller.createPatient
);
// A doctor gets only their own patients (scoped in the service).
router.get(
  '/',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR),
  validateRequest({ query: schemas.listPatientsQuery }),
  controller.listPatients
);

// Declared before /:patientId. The patient is taken from the token, never from the request.
router.get('/me', authorizeActiveRole(PATIENT), controller.getMyProfile);

// Doctors and patients are further restricted in the service (relationship / own record).
router.get(
  '/:patientId',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, PATIENT),
  validateRequest({ params: schemas.patientIdParams }),
  controller.getPatient
);
router.put(
  '/:patientId',
  authorizeActiveRole(ADMIN, RECEPTIONIST, PATIENT),
  validateRequest({ params: schemas.patientIdParams, body: schemas.updatePatient }),
  controller.updatePatient
);
router.get(
  '/:patientId/appointments',
  authorizeActiveRole(ADMIN, RECEPTIONIST, DOCTOR, PATIENT),
  validateRequest({ params: schemas.patientIdParams, query: schemas.patientAppointmentsQuery }),
  controller.listPatientAppointments
);

module.exports = router;
