'use strict';

const { Router } = require('express');
const controller = require('../controllers/print-job.controller');
const schemas = require('../validators/print-job.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

// The print log is Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

// Before any /:id route so "document-types" is never read as an id.
router.get('/document-types', controller.listDocumentTypes);
router.get('/', validateRequest({ query: schemas.listPrintJobsQuery }), controller.listPrintJobs);
router.post('/', validateRequest({ body: schemas.createPrintJob }), controller.createPrintJob);

module.exports = router;
