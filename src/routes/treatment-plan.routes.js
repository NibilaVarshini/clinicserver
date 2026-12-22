'use strict';

const { Router } = require('express');
const controller = require('../controllers/treatment-plan.controller');
const schemas = require('../validators/treatment-plan.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, DOCTOR, RECEPTIONIST, NURSE, PATIENT } = ROLES;
const params = { params: schemas.planIdParams };
const planners = authorizeActiveRole(ADMIN, DOCTOR);
const router = Router();

// Everyone signed in may read plans; a patient only sees their own (enforced in the service).
router.use(authenticateToken, authorizeActiveRole(ADMIN, DOCTOR, RECEPTIONIST, NURSE, PATIENT));

router.get('/', validateRequest({ query: schemas.listPlansQuery }), controller.listPlans);
router.post('/', planners, validateRequest({ body: schemas.createPlan }), controller.createPlan);
router.get('/:planId', validateRequest(params), controller.getPlan);
router.put('/:planId', planners, validateRequest({ ...params, body: schemas.updatePlan }), controller.updatePlan);
// Doctors plan; nurses (and doctors / admins) record each day's session.
router.post('/:planId/progress', authorizeActiveRole(ADMIN, DOCTOR, NURSE),validateRequest({ ...params, body: schemas.recordProgress }), controller.recordProgress);

module.exports = router;
