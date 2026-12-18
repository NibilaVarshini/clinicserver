'use strict';

const { Router } = require('express');
const controller = require('../controllers/employee.controller');
const schemas = require('../validators/employee.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.employeeIdParams };
const router = Router();

// Employee (HR) records are Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.get('/', validateRequest({ query: schemas.listEmployeesQuery }), controller.listEmployees);
router.post('/', validateRequest({ body: schemas.createEmployee }), controller.createEmployee);
router.get('/:employeeId', validateRequest(params), controller.getEmployee);
router.put('/:employeeId', validateRequest({ ...params, body: schemas.updateEmployee }), controller.updateEmployee);

module.exports = router;
