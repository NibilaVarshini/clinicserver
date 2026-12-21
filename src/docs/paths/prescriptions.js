'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, pagination, params, authResponses } = require('../helpers');
const { MAX_ITEMS } = require('../../validators/prescription.validator');

const person = {
  type: 'object',
  nullable: true,
  properties: { user_id: { type: 'integer' }, full_name: { type: 'string' } },
};

const examplePrescription = {
  prescription_id: 7,
  consultation_id: 12,
  appointment_id: 41,
  prescribed_date: '2026-12-21',
  version: 1,
  general_instructions: 'Ice pack for 15 minutes after exercises.',
  items: [
    {
      prescription_item_id: 31,
      medicine_id: 2,
      medicine_name: 'Aceclofenac 100 mg',
      medicine_type: 'Tablet',
      dosage: '1 tablet',
      frequency: 'Twice daily',
      duration: '5 days',
      instructions: 'After food',
    },
    {
      prescription_item_id: 32,
      medicine_id: null,
      medicine_name: 'Hot water fomentation',
      medicine_type: null,
      dosage: '10 minutes',
      frequency: 'Twice daily',
      duration: '1 week',
      instructions: null,
    },
  ],
  consultation: {
    consultation_id: 12,
    consultation_date: '2026-12-21T03:40:00.000Z',
    diagnosis: 'Post-operative ACL reconstruction – Phase 2 rehab',
    status: 'Completed',
  },
  patient: {
    patient_id: 10,
    patient_code: 'PT-2026-000010',
    full_name: 'John David',
    phone: '9876543210',
    gender: 'Male',
    date_of_birth: '1990-05-10',
  },
  doctor: {
    doctor_id: 5,
    full_name: 'Dr. Arjun Rao',
    specialization: 'Sports Physiotherapy',
    qualification: 'BPT, MPT',
    registration_number: 'TNPC-2018-00123',
  },
  created_by: { user_id: 20, full_name: 'Dr. Arjun Rao' },
  updated_by: { user_id: 20, full_name: 'Dr. Arjun Rao' },
  created_at: '2026-12-21T03:50:00.000Z',
  updated_at: '2026-12-21T03:50:00.000Z',
};

const itemInput = {
  type: 'object',
  required: ['dosage', 'frequency', 'duration'],
  description:
    'Send `medicine_id` for a catalogue medicine (its current catalogue name is stored, any medicine_name sent is ignored), ' +
    'or `medicine_name` for a free-text item.',
  properties: {
    medicine_id: { type: 'integer' },
    medicine_name: { type: 'string', minLength: 2, maxLength: 150 },
    dosage: { type: 'string', maxLength: 100, example: '1 tablet' },
    frequency: { type: 'string', maxLength: 100, example: 'Twice daily' },
    duration: { type: 'string', maxLength: 100, example: '5 days' },
    instructions: { type: 'string', maxLength: 500, nullable: true, example: 'After food' },
  },
};

const schemas = {
  PrescriptionItem: {
    type: 'object',
    properties: {
      prescription_item_id: { type: 'integer' },
      medicine_id: { type: 'integer', nullable: true },
      medicine_name: { type: 'string' },
      medicine_type: { type: 'string', nullable: true },
      unit_price: { type: 'number', nullable: true, description: "The medicine's current catalogue price" },
      dosage: { type: 'string', nullable: true },
      frequency: { type: 'string', nullable: true },
      duration: { type: 'string', nullable: true },
      instructions: { type: 'string', nullable: true },
    },
  },
  Prescription: {
    type: 'object',
    properties: {
      prescription_id: { type: 'integer' },
      consultation_id: { type: 'integer' },
      appointment_id: { type: 'integer' },
      prescribed_date: { type: 'string', format: 'date' },
      version: { type: 'integer' },
      general_instructions: { type: 'string', nullable: true },
      items: { type: 'array', items: ref('PrescriptionItem') },
      consultation: {
        type: 'object',
        properties: {
          consultation_id: { type: 'integer' },
          consultation_date: { type: 'string', format: 'date-time' },
          diagnosis: { type: 'string', nullable: true },
          status: { type: 'string' },
        },
      },
      patient: {
        type: 'object',
        properties: {
          patient_id: { type: 'integer' },
          patient_code: { type: 'string' },
          full_name: { type: 'string' },
          phone: { type: 'string', nullable: true },
          gender: { type: 'string', nullable: true },
          date_of_birth: { type: 'string', format: 'date', nullable: true },
        },
      },
      doctor: {
        type: 'object',
        properties: {
          doctor_id: { type: 'integer' },
          full_name: { type: 'string' },
          specialization: { type: 'string', nullable: true },
          qualification: { type: 'string', nullable: true },
          registration_number: { type: 'string', nullable: true },
        },
      },
      created_by: { oneOf: [{ type: 'integer' }, person], description: 'user_id in lists, { user_id, full_name } in details' },
      updated_by: { oneOf: [{ type: 'integer' }, person] },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    example: examplePrescription,
  },
  PrescriptionList: {
    type: 'object',
    properties: { prescriptions: { type: 'array', items: ref('Prescription') }, pagination },
  },
  CreatePrescriptionRequest: {
    type: 'object',
    required: ['consultation_id', 'items'],
    properties: {
      consultation_id: { type: 'integer' },
      items: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: itemInput },
      general_instructions: { type: 'string', maxLength: 2000, nullable: true },
    },
  },
  UpdatePrescriptionRequest: {
    type: 'object',
    description: 'Send items and/or general_instructions. `items` replaces every item.',
    properties: {
      items: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: itemInput },
      general_instructions: { type: 'string', maxLength: 2000, nullable: true },
      revision_reason: {
        type: 'string',
        minLength: 3,
        maxLength: 500,
        description: 'Required when the consultation is Completed',
      },
    },
  },
};

const prescriptionIdParam = params.path('prescriptionId');
const notFound = { 404: responseRef('NotFound') };
const badItems = errorResponse('Validation failed, or an item refers to an unknown / inactive medicine', {
  success: false,
  message: 'Validation failed',
  errors: [{ field: 'items.0.medicine_id', message: 'Etoricoxib 90 mg is inactive', location: 'body' }],
});

const exampleItems = [
  { medicine_id: 2, dosage: '1 tablet', frequency: 'Twice daily', duration: '5 days', instructions: 'After food' },
  { medicine_name: 'Hot water fomentation', dosage: '10 minutes', frequency: 'Twice daily', duration: '1 week' },
];

const paths = {
  '/prescriptions': {
    post: {
      tags: ['Prescriptions'],
      summary: 'Write the prescription for a consultation (Admin, assigned Doctor)',
      description:
        `One prescription per consultation, with 1–${MAX_ITEMS} items. The consultation must be \`In Progress\` ` +
        'or `Completed` (not a Draft). Patient and doctor are taken from the consultation; `prescribed_date` is ' +
        "today's clinic date.",
      operationId: 'createPrescription',
      security: bearer,
      requestBody: jsonBody('CreatePrescriptionRequest', {
        consultation_id: 12,
        items: exampleItems,
        general_instructions: 'Ice pack for 15 minutes after exercises.',
      }),
      responses: {
        201: success('Created', ref('Prescription')),
        ...authResponses,
        ...notFound,
        409: errorResponse('Consultation is a Draft, or already has a prescription', {
          success: false,
          message: 'This consultation already has a prescription',
          errors: [{ field: 'consultation_id', message: 'Prescription 7 already exists; update it instead' }],
        }),
        422: badItems,
      },
    },
    get: {
      tags: ['Prescriptions'],
      summary: 'List prescriptions with items (Admin: all; Doctor: own; Patient: own, completed consultations)',
      operationId: 'listPrescriptions',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        { name: 'patient_id', in: 'query', schema: { type: 'integer' } },
        { name: 'doctor_id', in: 'query', schema: { type: 'integer' } },
        { name: 'consultation_id', in: 'query', schema: { type: 'integer' } },
        { name: 'appointment_id', in: 'query', schema: { type: 'integer' } },
        params.date('from_date', 'Prescribed on or after'),
        params.date('to_date', 'Prescribed on or before'),
        { name: 'sort', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
      ],
      responses: {
        200: success('Prescriptions', ref('PrescriptionList')),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/prescriptions/{prescriptionId}': {
    parameters: [prescriptionIdParam],
    get: {
      tags: ['Prescriptions'],
      summary: 'Prescription details for the Rx pad',
      description: 'Includes the doctor\'s qualification and registration number and the patient\'s code, gender and date of birth.',
      operationId: 'getPrescription',
      security: bearer,
      responses: { 200: success('Prescription', ref('Prescription')), ...authResponses, ...notFound },
    },
    put: {
      tags: ['Prescriptions'],
      summary: 'Update a prescription (Admin, assigned Doctor)',
      description:
        'Before the consultation is completed the prescription is edited in place. Afterwards `revision_reason` ' +
        'is required: the current content (with items) is saved to the history and `version` goes up by one.',
      operationId: 'updatePrescription',
      security: bearer,
      requestBody: jsonBody('UpdatePrescriptionRequest', {
        items: [exampleItems[0]],
        revision_reason: 'Removed fomentation; patient reported skin irritation',
      }),
      responses: {
        200: success('Updated', ref('Prescription')),
        ...authResponses,
        ...notFound,
        422: badItems,
      },
    },
  },
  '/prescriptions/{prescriptionId}/history': {
    parameters: [prescriptionIdParam],
    get: {
      tags: ['Prescriptions'],
      summary: 'All versions of a prescription',
      operationId: 'getPrescriptionHistory',
      security: bearer,
      responses: {
        200: success('History', {
          allOf: [ref('VersionHistory'), { type: 'object', properties: { prescription_id: { type: 'integer' } } }],
        }),
        ...authResponses,
        ...notFound,
      },
    },
  },
};

module.exports = { schemas, paths };
