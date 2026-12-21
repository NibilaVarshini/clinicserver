'use strict';

const { Router } = require('express');
const controller = require('../controllers/prescription.controller');
const schemas = require('../validators/prescription.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, DOCTOR, PATIENT, RECEPTIONIST } = ROLES;
const params = { params: schemas.prescriptionIdParams };
const router = Router();

// Clinical records. Receptionists may only read prescriptions (to bill the
// medicines). Record-level scope (doctor: own; patient: own, completed
// consultations only) is enforced in the service.
router.use(authenticateToken);

router.post(
  '/',
  authorizeActiveRole(ADMIN, DOCTOR),
  validateRequest({ body: schemas.createPrescription }),
  controller.createPrescription
);
router.get(
  '/',
  authorizeActiveRole(ADMIN, DOCTOR, PATIENT, RECEPTIONIST),
  validateRequest({ query: schemas.listPrescriptionsQuery }),
  controller.listPrescriptions
);
router.get(
  '/:prescriptionId',
  authorizeActiveRole(ADMIN, DOCTOR, PATIENT, RECEPTIONIST),
  validateRequest(params),
  controller.getPrescription
);
router.put(
  '/:prescriptionId',
  authorizeActiveRole(ADMIN, DOCTOR),
  validateRequest({ ...params, body: schemas.updatePrescription }),
  controller.updatePrescription
);
router.get(
  '/:prescriptionId/history',
  authorizeActiveRole(ADMIN, DOCTOR, PATIENT),
  validateRequest(params),
  controller.getPrescriptionHistory
);

module.exports = router;
