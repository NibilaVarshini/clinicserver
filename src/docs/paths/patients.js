'use strict';

const {
  GENDERS,
  BLOOD_GROUPS,
  ref,
  responseRef,
  bearer,
  success,
  jsonBody,
  fields,
  pagination,
  params,
  authResponses,
} = require('../helpers');
const { ALL_STATUSES } = require('../../config/appointment-status');

const examplePatient = {
  patient_id: 7,
  patient_code: 'PT-2026-000007',
  user_id: 12,
  full_name: 'John David',
  email: 'john@example.com',
  phone: '9876543210',
  profile_image: null,
  date_of_birth: '1995-05-10',
  gender: 'Male',
  blood_group: 'O+',
  address: 'Chennai',
  emergency_contact_name: 'David',
  emergency_contact_phone: '9876543211',
  allergies: ['Penicillin'],
  medical_history: ['Type 2 diabetes'],
  is_active: true,
  account_status: 'active',
  must_change_password: true,
  registered_at: '2026-12-15T04:30:00.000Z',
  updated_at: '2026-12-15T04:30:00.000Z',
};

const schemas = {
  Patient: {
    type: 'object',
    description: 'Patient profile. Never contains password hashes or other authentication secrets.',
    properties: {
      patient_id: { type: 'integer' },
      patient_code: { type: 'string' },
      user_id: { type: 'integer' },
      full_name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      phone: { type: 'string' },
      profile_image: { type: 'string', nullable: true },
      date_of_birth: { type: 'string', format: 'date' },
      gender: { type: 'string', enum: GENDERS },
      blood_group: { type: 'string', enum: BLOOD_GROUPS },
      address: { type: 'string' },
      emergency_contact_name: { type: 'string' },
      emergency_contact_phone: { type: 'string' },
      allergies: { type: 'array', items: { type: 'string' }, description: 'Never null' },
      medical_history: { type: 'array', items: { type: 'string' }, description: 'Past conditions. Never null' },
      is_active: { type: 'boolean' },
      account_status: { type: 'string', enum: ['active', 'inactive'] },
      must_change_password: { type: 'boolean' },
      registered_at: fields.timestamp,
      updated_at: fields.timestamp,
    },
    example: examplePatient,
  },
  AssignedDoctor: {
    type: 'object',
    properties: {
      doctor_id: { type: 'integer' },
      full_name: { type: 'string' },
      specialization: { type: 'string' },
      qualification: { type: 'string' },
      experience_years: { type: 'integer' },
      consultation_fee: { type: 'number' },
      profile_image: { type: 'string', nullable: true },
      last_visit_date: { type: 'string', format: 'date', nullable: true, description: 'Last Completed appointment' },
      next_appointment_date: { type: 'string', format: 'date', nullable: true },
      appointment_count: { type: 'integer', description: 'Non-cancelled appointments with this doctor' },
    },
  },
  MyPatientProfile: {
    allOf: [
      ref('Patient'),
      {
        type: 'object',
        properties: {
          assigned_doctors: {
            type: 'array',
            description: 'Doctors the patient has non-cancelled appointments with',
            items: ref('AssignedDoctor'),
          },
        },
      },
    ],
  },
  CreatePatientRequest: {
    type: 'object',
    required: [
      'full_name',
      'email',
      'phone',
      'date_of_birth',
      'gender',
      'blood_group',
      'address',
      'emergency_contact_name',
      'emergency_contact_phone',
    ],
    description:
      'password is optional: without it the server generates a temporary password, returns it once and e-mails it. ' +
      'The patient must change the password at first login either way. Role, status and patient_code fields are rejected.',
    properties: {
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      password: fields.password,
      date_of_birth: { type: 'string', format: 'date' },
      gender: { type: 'string', enum: GENDERS, description: 'Case-insensitive' },
      blood_group: { type: 'string', enum: BLOOD_GROUPS },
      address: { type: 'string', minLength: 5, maxLength: 500 },
      emergency_contact_name: fields.fullName,
      emergency_contact_phone: fields.phone,
    },
  },
  PatientCreated: {
    type: 'object',
    properties: {
      user: ref('User'),
      patient_profile: ref('PatientProfile'),
      temporary_password: { type: 'string', description: 'Only when no password was sent. Shown once.' },
      note: { type: 'string' },
    },
  },
  UpdatePatientRequest: {
    type: 'object',
    minProperties: 1,
    description:
      'Partial update: send only the fields to change. email, password, role, account status and patient_code cannot be changed here.',
    properties: {
      full_name: fields.fullName,
      phone: fields.phone,
      date_of_birth: { type: 'string', format: 'date' },
      gender: { type: 'string', enum: GENDERS },
      blood_group: { type: 'string', enum: BLOOD_GROUPS },
      address: { type: 'string', minLength: 5, maxLength: 500 },
      emergency_contact_name: fields.fullName,
      emergency_contact_phone: fields.phone,
      allergies: {
        type: 'array',
        maxItems: 50,
        items: { type: 'string', minLength: 1, maxLength: 150 },
        description: 'Replaces the stored list. Duplicates are removed case-insensitively (first spelling kept).',
      },
      medical_history: {
        type: 'array',
        maxItems: 50,
        items: { type: 'string', minLength: 1, maxLength: 150 },
        description: 'Replaces the stored list. Same rules as allergies.',
      },
    },
  },
};

const patientIdParam = params.path('patientId');

const paths = {
  '/patients': {
    post: {
      tags: ['Patients'],
      summary: 'Register a patient (Admin, Receptionist)',
      description: 'Patients registering themselves use `POST /auth/register` instead.',
      operationId: 'createPatient',
      security: bearer,
      requestBody: jsonBody('CreatePatientRequest', {
        full_name: 'John David',
        email: 'john@example.com',
        phone: '9876543210',
        date_of_birth: '1995-05-10',
        gender: 'Male',
        blood_group: 'O+',
        address: 'Chennai',
        emergency_contact_name: 'David',
        emergency_contact_phone: '9876543211',
      }),
      responses: {
        201: success('Patient registered', ref('PatientCreated')),
        ...authResponses,
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
      },
    },
    get: {
      tags: ['Patients'],
      summary: 'List and search patients (Admin, Receptionist, Nurse, Doctor)',
      description:
        'Admin, Receptionist and Nurse see every patient. A Doctor sees only patients who have at least one ' +
        'non-cancelled appointment with them.',
      operationId: 'listPatients',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        {
          name: 'search',
          in: 'query',
          description: 'Matches name, patient code, phone or email (case-insensitive, partial)',
          schema: { type: 'string', maxLength: 100 },
        },
        { name: 'gender', in: 'query', schema: { type: 'string', enum: GENDERS } },
        { name: 'is_active', in: 'query', schema: { type: 'boolean' } },
        {
          name: 'sort',
          in: 'query',
          description: 'By registration date',
          schema: { type: 'string', enum: ['newest', 'oldest'], default: 'newest' },
        },
      ],
      responses: {
        200: success(
          'Patients',
          { type: 'object', properties: { patients: { type: 'array', items: ref('Patient') }, pagination } },
          {
            example: {
              success: true,
              message: 'Patients fetched successfully',
              data: { patients: [examplePatient], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
            },
          }
        ),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/patients/me': {
    get: {
      tags: ['Patients'],
      summary: 'My patient profile (Patient)',
      description: 'The patient is identified from the access token; no ID is accepted.',
      operationId: 'getMyPatientProfile',
      security: bearer,
      responses: {
        200: success('Own profile with assigned doctors', ref('MyPatientProfile')),
        ...authResponses,
      },
    },
  },
  '/patients/{patientId}': {
    parameters: [patientIdParam],
    get: {
      tags: ['Patients'],
      summary: 'Get a patient',
      description:
        'Admin, Receptionist and Nurse: any patient. Doctor: only patients they have a non-cancelled appointment with. ' +
        'Patient: only themselves. Anything else returns 404.',
      operationId: 'getPatient',
      security: bearer,
      responses: {
        200: success('Patient', ref('Patient')),
        ...authResponses,
        404: responseRef('NotFound'),
      },
    },
    put: {
      tags: ['Patients'],
      summary: 'Update patient details (Admin, Receptionist, Doctor for their own patients, own Patient)',
      operationId: 'updatePatient',
      security: bearer,
      requestBody: jsonBody('UpdatePatientRequest', { address: '42 Anna Salai, Chennai', phone: '9876500000' }),
      responses: {
        200: success('Updated patient', ref('Patient')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/patients/{patientId}/appointments': {
    parameters: [patientIdParam],
    get: {
      tags: ['Patients'],
      summary: 'Patient appointment history',
      description: 'Same access as GET /patients/{patientId}. A doctor sees only their own appointments with the patient.',
      operationId: 'listPatientAppointments',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        params.date('from_date', 'Appointments on or after this date'),
        params.date('to_date', 'Appointments on or before this date'),
        { name: 'status', in: 'query', schema: { type: 'string', enum: ALL_STATUSES } },
      ],
      responses: {
        200: success('Appointments, newest first', ref('AppointmentList')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/patients/{patientId}/vitals/latest': {
    parameters: [patientIdParam],
    get: {
      tags: ['Patients'],
      summary: 'Latest vitals of a patient',
      description:
        'The newest vitals row, recorded by the nurse after check-in or by the doctor with the consultation; ' +
        'data is null when none. Admin, Doctor (own patients), Nurse and Patient (own record, only vitals of ' +
        'completed consultations). Receptionists get 403.',
      operationId: 'getPatientLatestVitals',
      security: bearer,
      responses: {
        200: success('Latest vitals, or null', { allOf: [ref('AppointmentVitals')], nullable: true }),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
};

module.exports = { schemas, paths };
