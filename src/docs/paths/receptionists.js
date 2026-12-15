'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, fields, pagination, params, authResponses } = require('../helpers');

const exampleReceptionist = {
  receptionist_id: 3,
  user_id: 18,
  full_name: 'Sneha Pillai',
  email: 'reception@physio.com',
  phone: '+919900033445',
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
  ReceptionistProfile: {
    type: 'object',
    description: 'Work details from receptionist_profiles (also returned in /auth/me profiles.receptionist)',
    properties: {
      receptionist_id: { type: 'integer' },
      shift,
      joined_on: { ...joinedOn, nullable: true },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
  },
  Receptionist: {
    type: 'object',
    properties: {
      receptionist_id: { type: 'integer' },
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
    example: exampleReceptionist,
  },
  ReceptionistList: {
    type: 'object',
    properties: { receptionists: { type: 'array', items: ref('Receptionist') }, pagination },
  },
  ReceptionistCreatedResult: {
    type: 'object',
    properties: {
      receptionist: ref('Receptionist'),
      temporary_password: { type: 'string', description: 'Shown only once' },
      note: { type: 'string' },
    },
  },
  UpdateReceptionistRequest: {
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

const receptionistIdParam = params.path('receptionistId');
const duplicateContact = errorResponse('Email or phone already belongs to another account', {
  success: false,
  message: 'An account with these details already exists',
  errors: [{ field: 'phone', message: 'Phone number is already registered' }],
});
const adminOnly = 'Admin only. Users who do not hold the Receptionist role are 404.';

const paths = {
  '/receptionists': {
    post: {
      tags: ['Receptionists'],
      summary: 'Create a receptionist account',
      description:
        'Same as POST /admin/receptionists, but returns the receptionist record. The server generates a temporary ' +
        'password, returns it once and e-mails it; the receptionist must change it at first login.',
      operationId: 'createReceptionistRecord',
      security: bearer,
      requestBody: jsonBody('CreateReceptionistRequest', {
        full_name: 'Sneha Pillai',
        email: 'reception@physio.com',
        phone: '+919900033445',
        shift: 'Morning (8 AM – 2 PM)',
        joined_on: '2023-06-12',
      }),
      responses: {
        201: success('Created', ref('ReceptionistCreatedResult')),
        ...authResponses,
        409: duplicateContact,
        422: responseRef('ValidationError'),
      },
    },
    get: {
      tags: ['Receptionists'],
      summary: 'List receptionists',
      description: adminOnly,
      operationId: 'listReceptionists',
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
        200: success('Receptionists', ref('ReceptionistList')),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/receptionists/{receptionistId}': {
    parameters: [receptionistIdParam],
    get: {
      tags: ['Receptionists'],
      summary: 'Receptionist details',
      description: adminOnly,
      operationId: 'getReceptionist',
      security: bearer,
      responses: { 200: success('Receptionist', ref('Receptionist')), ...authResponses, 404: responseRef('NotFound') },
    },
    put: {
      tags: ['Receptionists'],
      summary: 'Update a receptionist',
      description: 'Partial update of name, email, phone, profile image, shift and joining date.',
      operationId: 'updateReceptionist',
      security: bearer,
      requestBody: jsonBody('UpdateReceptionistRequest', { shift: 'Evening (2 PM – 8 PM)' }),
      responses: {
        200: success('Updated', ref('Receptionist')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: duplicateContact,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/receptionists/{receptionistId}/status': {
    parameters: [receptionistIdParam],
    patch: {
      tags: ['Receptionists'],
      summary: 'Activate or deactivate a receptionist',
      description: 'Deactivating signs the receptionist out of every session and blocks login immediately.',
      operationId: 'setReceptionistStatus',
      security: bearer,
      requestBody: jsonBody('UpdateStatusRequest', { is_active: false }),
      responses: {
        200: success('Status changed', ref('Receptionist')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
};

module.exports = { schemas, paths };
