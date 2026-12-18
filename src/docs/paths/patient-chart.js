'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, fields, params, authResponses } = require('../helpers');
const { GOAL_TYPES, MAX_TREATMENT_DAY, SECTION_KEYS } = require('../../validators/patient-chart.validator');

const TAG = 'Patient chart';

const ACCESS_NOTE =
  'Admin: any patient. Doctor: only patients they have a non-cancelled appointment with (otherwise 404). ' +
  'Patient: own record, read only. Receptionist: 403 (no clinical data).';

const WRITE_NOTE =
  'Admin, or a Doctor with a non-cancelled appointment with the patient (otherwise 404). Patients and receptionists get 403.';

// ---------------------------------------------------------------------------
// Examples
// ---------------------------------------------------------------------------

const author = { user_id: 7, full_name: 'Dr. Kavya Raman' };

const textKeys = (keys, values = {}) => Object.fromEntries(keys.map((k) => [k, values[k] ?? '']));

const exampleAssessmentData = {
  mobile_2: '',
  occupation: 'Software engineer',
  height_cm: 172.5,
  weight_kg: 70,
  complaints: 'Right knee pain while climbing stairs',
  pain: { ...textKeys(SECTION_KEYS.pain, { site: 'Right knee', onset: 'Gradual, 3 weeks' }), vas: 6 },
  history: textKeys(SECTION_KEYS.history, { present: 'Twisting injury during football' }),
  observation: textKeys(SECTION_KEYS.observation, { gait: 'Antalgic' }),
  palpation: textKeys(SECTION_KEYS.palpation, { tenderness: 'Medial joint line' }),
  testing: textKeys(SECTION_KEYS.testing, { special: 'Lachman positive' }),
  diagnosis: 'ACL sprain',
  problem_list: 'Pain, reduced ROM, quadriceps weakness',
  treatment: {
    goal_type: 'short',
    short_term_goal: 'Reduce pain to VAS 3',
    long_term_goal: '',
    plan: 'IFT, quadriceps strengthening',
    days: [
      { day: 1, treatment: 'IFT 10 min, quad sets 3×10' },
      { day: 3, treatment: 'IFT 10 min, SLR 3×10' },
    ],
  },
};

const exampleAssessment = {
  patient_id: 12,
  version: 3,
  data: exampleAssessmentData,
  updated_by: author,
  updated_at: '2026-12-17T09:41:00.000Z',
};

const exampleReevaluation = {
  reevaluation_id: 4,
  reevaluation_date: '2026-12-10',
  pain_score: 5,
  findings: 'ROM knee flexion 0–110°',
  plan: 'Progress to closed-chain',
  created_by: author,
  created_at: '2026-12-10T10:02:11.000Z',
};

const exampleFollowUp = {
  follow_up_id: 2,
  follow_up_date: '2026-12-12',
  findings: 'Swelling reduced',
  next_follow_up_date: '2026-12-19',
  remarks: 'Continue home exercises',
  created_by: author,
  created_at: '2026-12-12T11:00:00.000Z',
};

const exampleNote = {
  note_id: 9,
  note_date: '2026-12-17',
  text: 'Patient reports better sleep.',
  created_by: author,
  created_at: '2026-12-17T09:30:00.000Z',
};

const exampleDocument = {
  document_id: 5,
  name: 'MRI report',
  content_type: 'image/jpeg',
  size_bytes: 812345,
  file_url: '/api/v1/patients/12/documents/5/file',
  uploaded_by: author,
  uploaded_at: '2026-12-16T15:20:00.000Z',
};

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const text = { type: 'string', maxLength: 2000, nullable: true, description: "'' or null clears the field" };
const textObject = (keys) => ({
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries(keys.map((k) => [k, text])),
});

const userRef = { allOf: [ref('UserRef')], nullable: true };

const schemas = {
  UserRef: {
    type: 'object',
    properties: { user_id: { type: 'integer' }, full_name: { type: 'string' } },
    example: author,
  },
  AssessmentData: {
    type: 'object',
    additionalProperties: false,
    description:
      'Mirrors the app forms one to one. Unknown keys at any level are rejected with 422. ' +
      'On read every key is present: text as "" and numbers as null when empty.',
    properties: {
      mobile_2: { ...fields.phone, nullable: true, description: 'Second mobile number; "" or null clears it' },
      occupation: text,
      height_cm: { type: 'number', minimum: 30, maximum: 250, nullable: true, description: 'At most 1 decimal' },
      weight_kg: { type: 'number', minimum: 1, maximum: 400, nullable: true, description: 'At most 1 decimal' },
      complaints: text,
      pain: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ...Object.fromEntries(SECTION_KEYS.pain.map((k) => [k, text])),
          vas: { type: 'integer', minimum: 0, maximum: 10, nullable: true, description: 'Visual Analogue Scale' },
        },
      },
      history: textObject(SECTION_KEYS.history),
      observation: textObject(SECTION_KEYS.observation),
      palpation: textObject(SECTION_KEYS.palpation),
      testing: textObject(SECTION_KEYS.testing),
      diagnosis: text,
      problem_list: text,
      treatment: {
        type: 'object',
        additionalProperties: false,
        description: 'goal_type is required when days is not empty.',
        properties: {
          goal_type: { type: 'string', enum: GOAL_TYPES, nullable: true },
          short_term_goal: text,
          long_term_goal: text,
          plan: text,
          days: {
            type: 'array',
            description:
              `Unique days, returned sorted. day is at most ${MAX_TREATMENT_DAY.short} for a short goal ` +
              `and ${MAX_TREATMENT_DAY.long} for a long goal.`,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['day'],
              properties: {
                day: { type: 'integer', minimum: 1, maximum: MAX_TREATMENT_DAY.long },
                treatment: { type: 'string', maxLength: 2000 },
              },
            },
          },
        },
      },
    },
    example: exampleAssessmentData,
  },
  Assessment: {
    type: 'object',
    properties: {
      patient_id: { type: 'integer' },
      version: { type: 'integer', description: '0 until the first save, then +1 on every update' },
      data: ref('AssessmentData'),
      updated_by: userRef,
      updated_at: { ...fields.timestamp, nullable: true },
    },
    example: exampleAssessment,
  },
  UpdateAssessmentRequest: {
    allOf: [
      ref('AssessmentData'),
      {
        type: 'object',
        properties: {
          expected_version: {
            type: 'integer',
            minimum: 0,
            description: 'Optional optimistic lock. If it is not the stored version the request fails with 409.',
          },
        },
      },
    ],
    description:
      'Any subset of the top-level keys. A scalar sent replaces the stored value (null or "" clears it). ' +
      'A section object sent (pain, history, observation, palpation, testing, treatment) replaces the whole ' +
      'section: its missing keys are reset to empty. Keys not sent are left untouched.',
  },
  Reevaluation: {
    type: 'object',
    properties: {
      reevaluation_id: { type: 'integer' },
      reevaluation_date: { type: 'string', format: 'date' },
      pain_score: { type: 'integer', minimum: 0, maximum: 10, nullable: true },
      findings: { type: 'string' },
      plan: { type: 'string', nullable: true },
      created_by: userRef,
      created_at: fields.timestamp,
    },
    example: exampleReevaluation,
  },
  CreateReevaluationRequest: {
    type: 'object',
    required: ['reevaluation_date', 'findings'],
    properties: {
      reevaluation_date: { type: 'string', format: 'date', description: 'Not in the future' },
      findings: { type: 'string', minLength: 1, maxLength: 2000 },
      pain_score: { type: 'integer', minimum: 0, maximum: 10, nullable: true },
      plan: { type: 'string', maxLength: 2000, nullable: true },
    },
  },
  FollowUp: {
    type: 'object',
    properties: {
      follow_up_id: { type: 'integer' },
      follow_up_date: { type: 'string', format: 'date' },
      findings: { type: 'string' },
      next_follow_up_date: { type: 'string', format: 'date', nullable: true },
      remarks: { type: 'string', nullable: true },
      created_by: userRef,
      created_at: fields.timestamp,
    },
    example: exampleFollowUp,
  },
  CreateFollowUpRequest: {
    type: 'object',
    required: ['follow_up_date', 'findings'],
    description: 'next_follow_up_date may not be before follow_up_date (422).',
    properties: {
      follow_up_date: { type: 'string', format: 'date' },
      findings: { type: 'string', minLength: 1, maxLength: 2000 },
      next_follow_up_date: { type: 'string', format: 'date', nullable: true },
      remarks: { type: 'string', maxLength: 2000, nullable: true },
    },
  },
  Note: {
    type: 'object',
    properties: {
      note_id: { type: 'integer' },
      note_date: { type: 'string', format: 'date' },
      text: { type: 'string' },
      created_by: userRef,
      created_at: fields.timestamp,
    },
    example: exampleNote,
  },
  CreateNoteRequest: {
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string', minLength: 1, maxLength: 2000 },
      note_date: { type: 'string', format: 'date', description: "Not in the future. Defaults to today's clinic date." },
    },
  },
  UpdateNoteRequest: {
    type: 'object',
    minProperties: 1,
    properties: {
      text: { type: 'string', minLength: 1, maxLength: 2000 },
      note_date: { type: 'string', format: 'date', description: 'Not in the future.' },
    },
  },
  RenameDocumentRequest: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string', minLength: 1, maxLength: 150 } },
  },
  PatientDocument: {
    type: 'object',
    properties: {
      document_id: { type: 'integer' },
      name: { type: 'string' },
      content_type: { type: 'string', enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
      size_bytes: { type: 'integer' },
      file_url: {
        type: 'string',
        description: 'API path (not a storage URL). Download it with the bearer token.',
      },
      uploaded_by: userRef,
      uploaded_at: fields.timestamp,
    },
    example: exampleDocument,
  },
  UploadDocumentRequest: {
    type: 'object',
    required: ['file'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: 'JPEG, PNG, WebP or PDF, at most 4 MB. The type is checked from the file contents.',
      },
      name: { type: 'string', minLength: 1, maxLength: 150, default: 'Medical document' },
    },
  },
  PatientChart: {
    type: 'object',
    properties: {
      assessment: ref('Assessment'),
      reevaluations: { type: 'array', items: ref('Reevaluation'), description: 'Oldest first' },
      follow_ups: { type: 'array', items: ref('FollowUp'), description: 'Oldest first' },
      notes: { type: 'array', items: ref('Note'), description: 'Newest first' },
      documents: { type: 'array', items: ref('PatientDocument'), description: 'Newest first' },
    },
    example: {
      assessment: exampleAssessment,
      reevaluations: [exampleReevaluation],
      follow_ups: [exampleFollowUp],
      notes: [exampleNote],
      documents: [exampleDocument],
    },
  },
  MedicalInfoRequest: {
    type: 'object',
    minProperties: 1,
    description:
      'Each array sent replaces the stored one. Items are 1-150 characters, at most 50; duplicates are removed ' +
      'case-insensitively, keeping the first spelling.',
    properties: {
      allergies: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 150 } },
      medical_history: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 150 } },
    },
  },
};

/** Same fields as the create request, all optional, at least one. */
const partialOf = (name, description) => {
  // eslint-disable-next-line no-unused-vars
  const { required, ...rest } = schemas[name];
  return { ...rest, minProperties: 1, description };
};
schemas.UpdateReevaluationRequest = partialOf('CreateReevaluationRequest', 'Partial update: at least one field.');
schemas.UpdateFollowUpRequest = partialOf(
  'CreateFollowUpRequest',
  'Partial update: at least one field. next_follow_up_date may not be before follow_up_date, ' +
    'checked against the stored values.'
);

// ---------------------------------------------------------------------------
// Responses and paths
// ---------------------------------------------------------------------------

const storageUnavailable = errorResponse('BLOB_READ_WRITE_TOKEN is not set on the server', {
  success: false,
  message: 'File storage is not configured',
  errors: [],
});

const tooLarge = errorResponse('File larger than 4 MB', {
  success: false,
  message: 'File is too large (max 4 MB)',
  errors: [],
});

const unsupportedType = errorResponse('Missing file, unsupported file type or invalid fields', {
  success: false,
  message: 'Unsupported file type',
  errors: [{ field: 'file', message: 'Only JPEG, PNG, WebP images and PDF documents are accepted', location: 'body' }],
});

const notAuthor = errorResponse('Not the author and not an admin', {
  success: false,
  message: 'Only the doctor who added this note or an admin can edit it',
  errors: [],
});

const deleted = (message) => success('Deleted', null, { example: { success: true, message, data: {} } });

const op = (summary, operationId, description, extra) => ({
  tags: [TAG],
  summary,
  operationId,
  description,
  security: bearer,
  ...extra,
});

const patientIdParam = params.path('patientId');

const paths = {
  '/patients/{patientId}/chart': {
    parameters: [patientIdParam],
    get: op('Whole patient chart in one call', 'getPatientChart', ACCESS_NOTE, {
      responses: {
        200: success('Assessment, re-evaluations, follow-ups, notes and documents', ref('PatientChart')),
        ...authResponses,
        404: responseRef('NotFound'),
      },
    }),
  },
  '/patients/{patientId}/assessment': {
    parameters: [patientIdParam],
    put: op('Save the assessment (partial, per section)', 'updateAssessment', WRITE_NOTE, {
      requestBody: jsonBody('UpdateAssessmentRequest', {
        diagnosis: 'ACL sprain',
        pain: { site: 'Right knee', vas: 6 },
        expected_version: 2,
      }),
      responses: {
        200: success('Full assessment', ref('Assessment')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: errorResponse('expected_version is not the stored version', {
          success: false,
          message: 'The assessment was changed by someone else. Reload and try again',
          errors: [{ field: 'expected_version', message: 'The current version is 3' }],
        }),
        422: errorResponse('Invalid field, unknown key or day beyond the goal limit', {
          success: false,
          message: 'Validation failed',
          errors: [
            {
              field: 'treatment.days.1.day',
              message: 'treatment.days[1].day must be at most 10 for this goal type',
              location: 'body',
            },
          ],
        }),
      },
    }),
  },
  '/patients/{patientId}/reevaluations': {
    parameters: [patientIdParam],
    post: op('Add a re-evaluation', 'createReevaluation', WRITE_NOTE, {
      requestBody: jsonBody('CreateReevaluationRequest', {
        reevaluation_date: '2026-12-10',
        findings: 'ROM knee flexion 0–110°',
        pain_score: 5,
        plan: 'Progress to closed-chain',
      }),
      responses: {
        201: success('Created', ref('Reevaluation')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
  },
  '/patients/{patientId}/reevaluations/{reevaluationId}': {
    parameters: [patientIdParam, params.path('reevaluationId')],
    put: op('Update a re-evaluation', 'updateReevaluation', WRITE_NOTE, {
      requestBody: jsonBody('UpdateReevaluationRequest', { pain_score: 4 }),
      responses: {
        200: success('Updated', ref('Reevaluation')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
    delete: op('Delete a re-evaluation', 'deleteReevaluation', WRITE_NOTE, {
      responses: { 200: deleted('Re-evaluation deleted successfully'), ...authResponses, 404: responseRef('NotFound') },
    }),
  },
  '/patients/{patientId}/follow-ups': {
    parameters: [patientIdParam],
    post: op('Add a follow-up', 'createFollowUp', WRITE_NOTE, {
      requestBody: jsonBody('CreateFollowUpRequest', {
        follow_up_date: '2026-12-12',
        findings: 'Swelling reduced',
        next_follow_up_date: '2026-12-19',
        remarks: 'Continue home exercises',
      }),
      responses: {
        201: success('Created', ref('FollowUp')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
  },
  '/patients/{patientId}/follow-ups/{followUpId}': {
    parameters: [patientIdParam, params.path('followUpId')],
    put: op('Update a follow-up', 'updateFollowUp', WRITE_NOTE, {
      requestBody: jsonBody('UpdateFollowUpRequest', { next_follow_up_date: '2026-12-26' }),
      responses: {
        200: success('Updated', ref('FollowUp')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
    delete: op('Delete a follow-up', 'deleteFollowUp', WRITE_NOTE, {
      responses: { 200: deleted('Follow-up deleted successfully'), ...authResponses, 404: responseRef('NotFound') },
    }),
  },
  '/patients/{patientId}/notes': {
    parameters: [patientIdParam],
    post: op('Add a clinical note', 'createNote', WRITE_NOTE, {
      requestBody: jsonBody('CreateNoteRequest', { text: 'Patient reports better sleep.' }),
      responses: {
        201: success('Created', ref('Note')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
  },
  '/patients/{patientId}/notes/{noteId}': {
    parameters: [patientIdParam, params.path('noteId')],
    put: op('Edit a note (Admin, or the Doctor who wrote it)', 'updateNote', 'Partial update. Other doctors get 403.', {
      requestBody: jsonBody('UpdateNoteRequest', { text: 'Patient reports better sleep; pain 3/10.' }),
      responses: {
        200: success('Updated', ref('Note')),
        ...authResponses,
        403: notAuthor,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
    delete: op('Delete a note (Admin, or the Doctor who wrote it)', 'deleteNote', 'Other doctors get 403.', {
      responses: { 200: deleted('Note deleted successfully'), ...authResponses, 403: notAuthor, 404: responseRef('NotFound') },
    }),
  },
  '/patients/{patientId}/documents': {
    parameters: [patientIdParam],
    post: op(
      'Upload a medical document',
      'uploadPatientDocument',
      `${WRITE_NOTE} Stored in Vercel Blob as a private file; it is only ever served through file_url.`,
      {
        requestBody: {
          required: true,
          content: { 'multipart/form-data': { schema: ref('UploadDocumentRequest') } },
        },
        responses: {
          201: success('Uploaded', ref('PatientDocument')),
          400: responseRef('BadRequest'),
          ...authResponses,
          404: responseRef('NotFound'),
          413: tooLarge,
          422: unsupportedType,
          503: storageUnavailable,
        },
      }
    ),
  },
  '/patients/{patientId}/documents/{documentId}/file': {
    parameters: [patientIdParam, params.path('documentId')],
    get: op(
      'Download a document file',
      'getPatientDocumentFile',
      `${ACCESS_NOTE} Streams the bytes with Content-Type and Content-Disposition: inline.`,
      {
        responses: {
          200: {
            description: 'The file',
            content: {
              'image/jpeg': { schema: { type: 'string', format: 'binary' } },
              'image/png': { schema: { type: 'string', format: 'binary' } },
              'image/webp': { schema: { type: 'string', format: 'binary' } },
              'application/pdf': { schema: { type: 'string', format: 'binary' } },
            },
          },
          ...authResponses,
          404: responseRef('NotFound'),
          503: storageUnavailable,
        },
      }
    ),
  },
  '/patients/{patientId}/documents/{documentId}': {
    parameters: [patientIdParam, params.path('documentId')],
    patch: op(
      'Rename a document (Admin, or the Doctor who uploaded it)',
      'renamePatientDocument',
      'Changes only the display name; the stored file is untouched. Other doctors get 403.',
      {
        requestBody: jsonBody('RenameDocumentRequest', { name: 'MRI report — right knee' }),
        responses: {
          200: success('Renamed', ref('PatientDocument')),
          ...authResponses,
          403: notAuthor,
          404: responseRef('NotFound'),
          422: responseRef('ValidationError'),
        },
      }
    ),
    delete: op(
      'Delete a document (Admin, or the Doctor who uploaded it)',
      'deletePatientDocument',
      'Deletes the row, then the stored file. Other doctors get 403.',
      {
        responses: {
          200: deleted('Document deleted successfully'),
          ...authResponses,
          403: notAuthor,
          404: responseRef('NotFound'),
          503: storageUnavailable,
        },
      }
    ),
  },
  '/patients/{patientId}/medical-info': {
    parameters: [patientIdParam],
    patch: op('Replace allergies and / or medical history', 'updateMedicalInfo', WRITE_NOTE, {
      requestBody: jsonBody('MedicalInfoRequest', { allergies: ['Latex', 'latex', 'Penicillin'] }),
      responses: {
        200: success('The patient, as GET /patients/{patientId} returns it', ref('Patient')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    }),
  },
};

module.exports = { schemas, paths, storageUnavailable, tooLarge };
