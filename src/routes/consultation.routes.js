'use strict';

const { Router } = require('express');
const controller = require('../controllers/consultation.controller');
const schemas = require('../validators/consultation.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, DOCTOR, PATIENT } = ROLES;
const params = { params: schemas.consultationIdParams };
const router = Router();

// Clinical records: receptionists have no access. Record-level scope
// (doctor: own; patient: own completed consultations) is enforced in the service.
router.use(authenticateToken);

router.post(
  '/',
  authorizeActiveRole(ADMIN, DOCTOR),
  validateRequest({ body: schemas.createConsultation }),
  controller.createConsultation
);
router.get(
  '/',
  authorizeActiveRole(ADMIN, DOCTOR, PATIENT),
  validateRequest({ query: schemas.listConsultationsQuery }),
  controller.listConsultations
);
router.get(
  '/:consultationId',
  authorizeActiveRole(ADMIN, DOCTOR, PATIENT),
  validateRequest(params),
  controller.getConsultation
);
router.put(
  '/:consultationId',
  authorizeActiveRole(ADMIN, DOCTOR),
  validateRequest({ ...params, body: schemas.updateConsultation }),
  controller.updateConsultation
);
router.patch(
  '/:consultationId/complete',
  authorizeActiveRole(ADMIN, DOCTOR),
  validateRequest(params),
  controller.completeConsultation
);
router.get(
  '/:consultationId/history',
  authorizeActiveRole(ADMIN, DOCTOR, PATIENT),
  validateRequest(params),
  controller.getConsultationHistory
);

module.exports = router;
