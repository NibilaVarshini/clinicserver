'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, pagination, params, authResponses } = require('../helpers');

const exampleMedicine = {
  medicine_id: 2,
  medicine_name: 'Aceclofenac 100 mg',
  medicine_type: 'Tablet',
  category: 'NSAID',
  description: null,
  is_active: true,
  created_at: '2026-12-15T04:30:00.000Z',
  updated_at: '2026-12-15T04:30:00.000Z',
};

const schemas = {
  Medicine: {
    type: 'object',
    properties: {
      medicine_id: { type: 'integer' },
      medicine_name: { type: 'string' },
      medicine_type: { type: 'string', nullable: true, example: 'Tablet' },
      category: { type: 'string', nullable: true, example: 'NSAID' },
      description: { type: 'string', nullable: true },
      price: { type: 'number', nullable: true, example: 45, description: 'Catalogue price per unit; null when not set' },
      is_active: { type: 'boolean' },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time', nullable: true },
    },
    example: exampleMedicine,
  },
  MedicineList: {
    type: 'object',
    properties: { medicines: { type: 'array', items: ref('Medicine') }, pagination },
  },
  CreateMedicineRequest: {
    type: 'object',
    required: ['medicine_name'],
    properties: {
      medicine_name: { type: 'string', minLength: 2, maxLength: 150 },
      medicine_type: { type: 'string', maxLength: 50, example: 'Tablet' },
      category: { type: 'string', maxLength: 100, example: 'NSAID' },
      description: { type: 'string', maxLength: 1000 },
      price: { type: 'number', minimum: 0, nullable: true },
    },
  },
  UpdateMedicineRequest: {
    type: 'object',
    minProperties: 1,
    properties: {
      medicine_name: { type: 'string', minLength: 2, maxLength: 150 },
      medicine_type: { type: 'string', maxLength: 50, nullable: true },
      category: { type: 'string', maxLength: 100, nullable: true },
      description: { type: 'string', maxLength: 1000, nullable: true },
      price: { type: 'number', minimum: 0, nullable: true },
    },
  },
  MedicineStatusRequest: {
    type: 'object',
    required: ['is_active'],
    properties: { is_active: { type: 'boolean' } },
  },
};

const medicineIdParam = params.path('medicineId');
const duplicateName = errorResponse('A medicine with the same name (case-insensitive) exists', {
  success: false,
  message: 'A medicine with this name already exists',
  errors: [{ field: 'medicine_name', message: 'medicine_name already exists' }],
});

const paths = {
  '/medicines': {
    get: {
      tags: ['Medicines'],
      summary: 'Medicine catalogue (Admin, Doctor)',
      description: 'Active medicines, sorted by name. Only an Admin can include inactive ones.',
      operationId: 'listMedicines',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        { name: 'search', in: 'query', description: 'Part of the name', schema: { type: 'string' } },
        { name: 'medicine_type', in: 'query', schema: { type: 'string' } },
        { name: 'category', in: 'query', schema: { type: 'string' } },
        { name: 'include_inactive', in: 'query', description: 'Admin only', schema: { type: 'boolean', default: false } },
      ],
      responses: { 200: success('Medicines', ref('MedicineList')), ...authResponses, 422: responseRef('ValidationError') },
    },
    post: {
      tags: ['Medicines'],
      summary: 'Add a medicine (Admin)',
      operationId: 'createMedicine',
      security: bearer,
      requestBody: jsonBody('CreateMedicineRequest', {
        medicine_name: 'Aceclofenac 100 mg',
        medicine_type: 'Tablet',
        category: 'NSAID',
      }),
      responses: {
        201: success('Created', ref('Medicine')),
        ...authResponses,
        409: duplicateName,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/medicines/{medicineId}': {
    parameters: [medicineIdParam],
    get: {
      tags: ['Medicines'],
      summary: 'Medicine details (Admin, Doctor)',
      description: 'Inactive medicines are 404 for doctors.',
      operationId: 'getMedicine',
      security: bearer,
      responses: { 200: success('Medicine', ref('Medicine')), ...authResponses, 404: responseRef('NotFound') },
    },
    put: {
      tags: ['Medicines'],
      summary: 'Update a medicine (Admin)',
      description: 'Partial update. Existing prescriptions keep the name they were written with.',
      operationId: 'updateMedicine',
      security: bearer,
      requestBody: jsonBody('UpdateMedicineRequest', { category: 'Topical NSAID' }),
      responses: {
        200: success('Updated', ref('Medicine')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: duplicateName,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/medicines/{medicineId}/status': {
    parameters: [medicineIdParam],
    patch: {
      tags: ['Medicines'],
      summary: 'Activate or deactivate a medicine (Admin)',
      description: 'Medicines are never deleted (prescription items refer to them). Inactive ones cannot be prescribed.',
      operationId: 'setMedicineStatus',
      security: bearer,
      requestBody: jsonBody('MedicineStatusRequest', { is_active: false }),
      responses: {
        200: success('Status changed', ref('Medicine')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
};

module.exports = { schemas, paths };
