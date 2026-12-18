'use strict';

const { Router } = require('express');
const controller = require('../controllers/patient-chart.controller');
const schemas = require('../validators/patient-chart.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { requireBlobStorage, uploadSingleFile, requireFile } = require('../middlewares/upload.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, DOCTOR, PATIENT } = ROLES;

/**
 * Patient chart: /patients/:patientId/... (mounted by patient.routes.js,
 * which already runs authenticateToken).
 *
 * Clinical data: receptionists are refused here (403), as with consultations.
 * Record scope (doctor: patients they have a non-cancelled appointment with;
 * patient: own record, read only) is enforced in the service, with 404.
 */
const router = Router({ mergeParams: true });

const canRead = authorizeActiveRole(ADMIN, DOCTOR, PATIENT);
const canWrite = authorizeActiveRole(ADMIN, DOCTOR);
const patientParams = { params: schemas.patientIdParams };

router.get('/chart', canRead, validateRequest(patientParams), controller.getChart);

router.put(
  '/assessment',
  canWrite,
  validateRequest({ ...patientParams, body: schemas.updateAssessment }),
  controller.updateAssessment
);

router.post(
  '/reevaluations',
  canWrite,
  validateRequest({ ...patientParams, body: schemas.createReevaluation }),
  controller.createReevaluation
);
router.put(
  '/reevaluations/:reevaluationId',
  canWrite,
  validateRequest({ params: schemas.reevaluationParams, body: schemas.updateReevaluation }),
  controller.updateReevaluation
);
router.delete(
  '/reevaluations/:reevaluationId',
  canWrite,
  validateRequest({ params: schemas.reevaluationParams }),
  controller.deleteReevaluation
);

router.post(
  '/follow-ups',
  canWrite,
  validateRequest({ ...patientParams, body: schemas.createFollowUp }),
  controller.createFollowUp
);
router.put(
  '/follow-ups/:followUpId',
  canWrite,
  validateRequest({ params: schemas.followUpParams, body: schemas.updateFollowUp }),
  controller.updateFollowUp
);
router.delete(
  '/follow-ups/:followUpId',
  canWrite,
  validateRequest({ params: schemas.followUpParams }),
  controller.deleteFollowUp
);

router.post('/notes', canWrite, validateRequest({ ...patientParams, body: schemas.createNote }), controller.createNote);
// Edit and delete: Admin, or the doctor who wrote it (checked in the service).
router.put(
  '/notes/:noteId',
  canWrite,
  validateRequest({ params: schemas.noteParams, body: schemas.updateNote }),
  controller.updateNote
);
router.delete('/notes/:noteId', canWrite, validateRequest({ params: schemas.noteParams }), controller.deleteNote);

// Uploads: the role check runs before multer, so anonymous or refused callers never get a file buffered.
router.post(
  '/documents',
  canWrite,
  requireBlobStorage,
  validateRequest(patientParams),
  uploadSingleFile,
  requireFile,
  validateRequest({ body: schemas.uploadDocument }),
  controller.uploadDocument
);
router.get(
  '/documents/:documentId/file',
  canRead,
  requireBlobStorage,
  validateRequest({ params: schemas.documentParams }),
  controller.getDocumentFile
);
// Rename and delete: Admin, or the doctor who uploaded it (checked in the service).
// Renaming touches only the database row, so it works without Blob storage.
router.patch(
  '/documents/:documentId',
  canWrite,
  validateRequest({ params: schemas.documentParams, body: schemas.renameDocument }),
  controller.renameDocument
);
router.delete(
  '/documents/:documentId',
  canWrite,
  requireBlobStorage,
  validateRequest({ params: schemas.documentParams }),
  controller.deleteDocument
);

router.patch(
  '/medical-info',
  canWrite,
  validateRequest({ ...patientParams, body: schemas.updateMedicalInfo }),
  controller.updateMedicalInfo
);

module.exports = router;
