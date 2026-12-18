'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, fields, pagination, params, authResponses } = require('../helpers');

const exampleNurse = {
  nurse_id: 2,
  user_id: 24,
  full_name: 'Priya N',
  email: 'nurse@physio.com',
  phone: '+919900077889',
  profile_image: null,
  shift: 'Morning (8 AM – 2 PM)',
  joined_on: '2023-06-12',
  is_active: true,
  status: 'active',
  must_change_password: false,
  created_at: '2023-06-12T04:30:00.000Z',
  updated_at: '2026-12-15T04:30:00.000Z',
};

const shift = { type: 'string', maxLength: 100, nullable: true, example: 'Morning (8 AM – 2 PM)' };
const joinedOn = { type: 'string', format: 'date', description: 'Not in the future', example: '2023-06-12' };

const schemas = {
  CreateNurseRequest: {
    allOf: [
      ref('StaffAccountRequest'),
      {
        type: 'object',
        properties: {
          shift,
          joined_on: { ...joinedOn, description: "Not in the future. Defaults to today's clinic date." },
        },
      },
    ],
  },
  NurseProfile: {
    type: 'object',
    description: 'Work details from nurse_profiles (also returned in /auth/me profiles.nurse)',
    properties: {
      nurse_id: { type: 'integer' },
      shift,
      joined_on: { ...joinedOn, nullable: true },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
  },
  Nurse: {
    type: 'object',
    properties: {
      nurse_id: { type: 'integer' },
      user_id: { type: 'integer' },
      full_name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      phone: { type: 'string' },
      profile_image: { type: 'string', nullable: true },
      shift,
      joined_on: { ...joinedOn, nullable: true },
      is_active: { type: 'boolean' },
      status: { type: 'string', enum: ['active', 'inactive'] },
      must_change_password: { type: 'boolean', description: 'true until the temporary password is changed' },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    example: exampleNurse,
  },
  NurseList: {
    type: 'object',
    properties: { nurses: { type: 'array', items: ref('Nurse') }, pagination },
  },
  NurseCreatedResult: {
    type: 'object',
    properties: {
      nurse: ref('Nurse'),
      temporary_password: { type: 'string', description: 'Shown only once' },
      note: { type: 'string' },
    },
  },
  UpdateNurseRequest: {
    type: 'object',
    minProperties: 1,
    description: 'Partial update. password and role fields are rejected.',
    properties: {
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      profile_image: { type: 'string', format: 'uri', maxLength: 1000, nullable: true },
      shift,
      joined_on: joinedOn,
    },
  },
};

const nurseIdParam = params.path('nurseId');
const duplicateContact = errorResponse('Email or phone already belongs to another account', {
  success: false,
  message: 'An account with these details already exists',
  errors: [{ field: 'phone', message: 'Phone number is already registered' }],
});
const adminOnly = 'Admin only. Users who do not hold the Nurse role are 404.';

const paths = {
  '/nurses': {
    post: {
      tags: ['Nurses'],
      summary: 'Create a nurse account',
      description:
        'Same as POST /admin/nurses, but returns the nurse record. The server generates a temporary ' +
        'password, returns it once and e-mails it; the nurse must change it at first login.',
      operationId: 'createNurseRecord',
      security: bearer,
      requestBody: jsonBody('CreateNurseRequest', {
        full_name: 'Priya N',
        email: 'nurse@physio.com',
        phone: '+919900077889',
        shift: 'Morning (8 AM – 2 PM)',
        joined_on: '2023-06-12',
      }),
      responses: {
        201: success('Created', ref('NurseCreatedResult')),
        ...authResponses,
        409: duplicateContact,
        422: responseRef('ValidationError'),
      },
    },
    get: {
      tags: ['Nurses'],
      summary: 'List nurses',
      description: adminOnly,
      operationId: 'listNurses',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        { name: 'search', in: 'query', description: 'Name, email or phone', schema: { type: 'string' } },
        { name: 'is_active', in: 'query', schema: { type: 'boolean' } },
        { name: 'shift', in: 'query', description: 'Exact shift, case-insensitive', schema: { type: 'string' } },
        {
          name: 'sort',
          in: 'query',
          schema: { type: 'string', enum: ['newest', 'oldest', 'name'], default: 'newest' },
        },
      ],
      responses: {
        200: success('Nurses', ref('NurseList')),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/nurses/{nurseId}': {
    parameters: [nurseIdParam],
    get: {
      tags: ['Nurses'],
      summary: 'Nurse details',
      description: adminOnly,
      operationId: 'getNurse',
      security: bearer,
      responses: { 200: success('Nurse', ref('Nurse')), ...authResponses, 404: responseRef('NotFound') },
    },
    put: {
      tags: ['Nurses'],
      summary: 'Update a nurse',
      description: 'Partial update of name, email, phone, profile image, shift and joining date.',
      operationId: 'updateNurse',
      security: bearer,
      requestBody: jsonBody('UpdateNurseRequest', { shift: 'Evening (2 PM – 8 PM)' }),
      responses: {
        200: success('Updated', ref('Nurse')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: duplicateContact,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/nurses/{nurseId}/status': {
    parameters: [nurseIdParam],
    patch: {
      tags: ['Nurses'],
      summary: 'Activate or deactivate a nurse',
      description: 'Deactivating signs the nurse out of every session and blocks login immediately.',
      operationId: 'setNurseStatus',
      security: bearer,
      requestBody: jsonBody('UpdateStatusRequest', { is_active: false }),
      responses: {
        200: success('Status changed', ref('Nurse')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
};

module.exports = { schemas, paths };
