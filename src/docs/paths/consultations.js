'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, pagination, params, authResponses } = require('../helpers');
const { ALL_CONSULTATION_STATUSES, EDITABLE_CONSULTATION_STATUSES } = require('../../config/consultation-status');

const statusSchema = { type: 'string', enum: [...ALL_CONSULTATION_STATUSES] };
const nullableText = (maxLength) => ({ type: 'string', maxLength, nullable: true });
const person = {
  type: 'object',
  nullable: true,
  properties: { user_id: { type: 'integer' }, full_name: { type: 'string' } },
};

const exampleConsultation = {
  consultation_id: 12,
  appointment_id: 41,
  consultation_date: '2026-12-21T03:40:00.000Z',
  status: 'In Progress',
  version: 1,
  chief_complaint: 'Stiffness and pain in left knee, 6 weeks after ACL surgery',
  symptoms: ['Knee stiffness', 'Swelling', 'Difficulty climbing stairs'],
  diagnosis: 'Post-operative ACL reconstruction – Phase 2 rehab',
  observations: 'Mild effusion, well-healed scar, quadriceps wasting noted.',
  doctor_notes: 'Patient motivated. Advised to avoid pivoting movements.',
  treatment_recommendations: 'Progressive quadriceps strengthening, ROM exercises, cryotherapy after sessions.',
  mobility_assessment: { range_of_motion: 'Flexion 95°, extension -5°', gait: 'Antalgic gait', strength: 'Quadriceps 3/5' },
  vitals: { blood_pressure: '120/80', pulse_rate: 76, temperature: null, weight: 72.5, height: null, pain_level: 6 },
  vitals_recorded_at: '2026-12-21T03:40:00.000Z',
  appointment: {
    appointment_id: 41,
    appointment_date: '2026-12-21',
    start_time: '09:00',
    end_time: '09:30',
    appointment_type: 'Follow-up',
    status: 'In Consultation',
  },
  patient: {
    patient_id: 10,
    patient_code: 'PT-2026-000010',
    full_name: 'John David',
    gender: 'Male',
    date_of_birth: '1990-05-10',
  },
  doctor: { doctor_id: 5, full_name: 'Dr. Arjun Rao', specialization: 'Sports Physiotherapy', qualification: 'BPT, MPT' },
  prescription_id: null,
  prescription: null,
  completed_at: null,
  created_by: { user_id: 20, full_name: 'Dr. Arjun Rao' },
  updated_by: { user_id: 20, full_name: 'Dr. Arjun Rao' },
  created_at: '2026-12-21T03:40:00.000Z',
  updated_at: '2026-12-21T03:40:00.000Z',
};

const mobilityAssessment = {
  type: 'object',
  nullable: true,
  description: 'Physiotherapy assessment. Every key is optional.',
  properties: {
    range_of_motion: nullableText(500),
    gait: nullableText(500),
    strength: nullableText(500),
    posture: nullableText(500),
    special_tests: nullableText(1000),
    notes: nullableText(1000),
  },
};

const vitals = {
  type: 'object',
  description: 'Stored in patient_vitals (one row per consultation). On update, only the fields sent change.',
  properties: {
    blood_pressure: { type: 'string', pattern: '^\\d{2,3}/\\d{2,3}$', example: '120/80', nullable: true },
    pulse_rate: { type: 'number', minimum: 20, maximum: 250, nullable: true, description: 'bpm' },
    temperature: { type: 'number', minimum: 30, maximum: 45, nullable: true, description: '°C' },
    weight: { type: 'number', minimum: 0.5, maximum: 500, nullable: true, description: 'kg' },
    height: { type: 'number', minimum: 20, maximum: 272, nullable: true, description: 'cm' },
    pain_level: { type: 'integer', minimum: 0, maximum: 10, nullable: true },
  },
};

const clinicalProperties = {
  chief_complaint: nullableText(2000),
  symptoms: {
    oneOf: [
      { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 200 } },
      { type: 'string', description: 'One symptom per line' },
    ],
    nullable: true,
  },
  diagnosis: nullableText(2000),
  observations: nullableText(4000),
  doctor_notes: nullableText(4000),
  treatment_recommendations: nullableText(4000),
  mobility_assessment: mobilityAssessment,
  vitals,
};

const schemas = {
  Consultation: {
    type: 'object',
    properties: {
      consultation_id: { type: 'integer' },
      appointment_id: { type: 'integer' },
      consultation_date: { type: 'string', format: 'date-time' },
      status: statusSchema,
      version: { type: 'integer', description: 'Goes up by one on every change after completion' },
      ...clinicalProperties,
      symptoms: { type: 'array', items: { type: 'string' } },
      vitals: { ...vitals, nullable: true },
      vitals_recorded_at: { type: 'string', format: 'date-time', nullable: true },
      appointment: {
        type: 'object',
        properties: {
          appointment_id: { type: 'integer' },
          appointment_date: { type: 'string', format: 'date' },
          start_time: { type: 'string' },
          end_time: { type: 'string' },
          appointment_type: { type: 'string', nullable: true },
          status: { type: 'string' },
        },
      },
      patient: {
        type: 'object',
        properties: {
          patient_id: { type: 'integer' },
          patient_code: { type: 'string' },
          full_name: { type: 'string' },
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
        },
      },
      prescription_id: { type: 'integer', nullable: true },
      completed_at: { type: 'string', format: 'date-time', nullable: true },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
  },
  ConsultationDetails: {
    allOf: [
      ref('Consultation'),
      {
        type: 'object',
        properties: {
          created_by: person,
          updated_by: person,
          prescription: {
            type: 'object',
            nullable: true,
            properties: {
              prescription_id: { type: 'integer' },
              prescribed_date: { type: 'string', format: 'date' },
              version: { type: 'integer' },
              general_instructions: { type: 'string', nullable: true },
              item_count: { type: 'integer' },
            },
          },
        },
      },
    ],
    example: exampleConsultation,
  },
  ConsultationList: {
    type: 'object',
    properties: { consultations: { type: 'array', items: ref('Consultation') }, pagination },
  },
  CreateConsultationRequest: {
    type: 'object',
    required: ['appointment_id'],
    properties: {
      appointment_id: { type: 'integer' },
      ...clinicalProperties,
      status: { type: 'string', enum: [...EDITABLE_CONSULTATION_STATUSES], default: 'In Progress' },
    },
  },
  UpdateConsultationRequest: {
    type: 'object',
    description: 'Partial update: send at least one clinical field or status.',
    properties: {
      ...clinicalProperties,
      status: { type: 'string', enum: [...EDITABLE_CONSULTATION_STATUSES] },
      revision_reason: {
        type: 'string',
        minLength: 3,
        maxLength: 500,
        description: 'Required when the consultation is Completed',
      },
    },
  },
  VersionHistory: {
    type: 'object',
    description: 'Newest version first. `data` is the full content of that version.',
    properties: {
      current_version: { type: 'integer' },
      versions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            version: { type: 'integer' },
            is_current: { type: 'boolean' },
            revision_reason: { type: 'string', nullable: true, description: 'Why this version was created (null for v1)' },
            revised_by: person,
            revised_at: { type: 'string', format: 'date-time', nullable: true },
            data: { type: 'object' },
          },
        },
      },
    },
  },
};

const consultationIdParam = params.path('consultationId');
const notFound = { 404: responseRef('NotFound') };
const revisionReasonMissing = errorResponse('revision_reason missing for a completed consultation', {
  success: false,
  message: 'Validation failed',
  errors: [
    {
      field: 'revision_reason',
      message: 'revision_reason is required to change a completed consultation',
      location: 'body',
    },
  ],
});

const paths = {
  '/consultations': {
    post: {
      tags: ['Consultations'],
      summary: 'Record the consultation for an appointment (Admin, assigned Doctor)',
      description:
        'The appointment must be `Checked In`, `In Consultation` or `Completed` and dated today or earlier ' +
        '(Admin may record ahead). One consultation per appointment. `patient_id` and `doctor_id` are taken from ' +
        'the appointment. A `Checked In` appointment moves to `In Consultation` in the same transaction ' +
        '(written to its status history).',
      operationId: 'createConsultation',
      security: bearer,
      requestBody: jsonBody('CreateConsultationRequest', {
        appointment_id: 41,
        chief_complaint: 'Stiffness and pain in left knee, 6 weeks after ACL surgery',
        symptoms: ['Knee stiffness', 'Swelling'],
        diagnosis: 'Post-operative ACL reconstruction – Phase 2 rehab',
        observations: 'Mild effusion, well-healed scar.',
        doctor_notes: 'Avoid pivoting movements.',
        treatment_recommendations: 'Quadriceps strengthening, ROM exercises.',
        mobility_assessment: { range_of_motion: 'Flexion 95°', gait: 'Antalgic', strength: 'Quadriceps 3/5' },
        vitals: { blood_pressure: '120/80', pulse_rate: 76, pain_level: 6 },
      }),
      responses: {
        201: success('Created', ref('ConsultationDetails')),
        400: errorResponse('Appointment is in the future', {
          success: false,
          message: 'A consultation can only be recorded on or after the appointment date',
          errors: [],
        }),
        ...authResponses,
        ...notFound,
        409: errorResponse('Wrong appointment status, or a consultation already exists', {
          success: false,
          message: 'A consultation already exists for this appointment',
          errors: [{ field: 'appointment_id', message: 'Consultation 12 already exists; update it instead' }],
        }),
        422: responseRef('ValidationError'),
      },
    },
    get: {
      tags: ['Consultations'],
      summary: 'List consultations (Admin: all; Doctor: own; Patient: own completed)',
      operationId: 'listConsultations',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        { name: 'patient_id', in: 'query', schema: { type: 'integer' } },
        { name: 'doctor_id', in: 'query', schema: { type: 'integer' } },
        { name: 'appointment_id', in: 'query', schema: { type: 'integer' } },
        { name: 'status', in: 'query', schema: statusSchema },
        params.date('from_date', 'Appointment date on or after'),
        params.date('to_date', 'Appointment date on or before'),
        { name: 'sort', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
      ],
      responses: {
        200: success('Consultations', ref('ConsultationList')),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/consultations/{consultationId}': {
    parameters: [consultationIdParam],
    get: {
      tags: ['Consultations'],
      summary: 'Consultation details (Admin, assigned Doctor, owning Patient once completed)',
      operationId: 'getConsultation',
      security: bearer,
      responses: { 200: success('Consultation', ref('ConsultationDetails')), ...authResponses, ...notFound },
    },
    put: {
      tags: ['Consultations'],
      summary: 'Update a consultation (Admin, assigned Doctor)',
      description:
        'Partial update. Before completion the record is edited in place. Once `Completed`, `revision_reason` ' +
        'is required: the current content is saved to the history and `version` goes up by one. ' +
        'A completed consultation cannot go back to Draft / In Progress.',
      operationId: 'updateConsultation',
      security: bearer,
      requestBody: jsonBody('UpdateConsultationRequest', {
        diagnosis: 'Post-operative ACL reconstruction – progressing well',
        vitals: { pain_level: 3 },
        revision_reason: 'Corrected diagnosis after review',
      }),
      responses: {
        200: success('Updated', ref('ConsultationDetails')),
        ...authResponses,
        ...notFound,
        409: responseRef('Conflict'),
        422: revisionReasonMissing,
      },
    },
  },
  '/consultations/{consultationId}/complete': {
    parameters: [consultationIdParam],
    patch: {
      tags: ['Consultations'],
      summary: 'Complete a consultation (Admin, assigned Doctor)',
      description:
        'Needs at least a chief_complaint or a diagnosis. If the appointment is `In Consultation` it moves to ' +
        '`Completed` in the same transaction. After this the patient can see the consultation and its prescription.',
      operationId: 'completeConsultation',
      security: bearer,
      responses: {
        200: success('Completed', ref('ConsultationDetails')),
        ...authResponses,
        ...notFound,
        409: errorResponse('Already completed', {
          success: false,
          message: 'The consultation is already completed',
          errors: [],
        }),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/consultations/{consultationId}/history': {
    parameters: [consultationIdParam],
    get: {
      tags: ['Consultations'],
      summary: 'All versions of a consultation',
      operationId: 'getConsultationHistory',
      security: bearer,
      responses: {
        200: success('History', {
          allOf: [ref('VersionHistory'), { type: 'object', properties: { consultation_id: { type: 'integer' } } }],
        }),
        ...authResponses,
        ...notFound,
      },
    },
  },
};

module.exports = { schemas, paths };
