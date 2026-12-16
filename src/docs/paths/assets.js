'use strict';

const { ref, responseRef, bearer, success, jsonBody, pagination, params, authResponses } = require('../helpers');
const { ASSET_CATEGORIES, ASSET_STATUS, ALL_ASSET_STATUSES, PAYMENT_MODES } = require('../../config/asset-expense');

const exampleAsset = {
  asset_id: 3,
  name: 'Split AC 1.5T',
  category: 'AC',
  quantity: 2,
  location: 'Reception + Room B',
  purchase_date: '2024-03-18',
  cost: 68000,
  status: 'Active',
  warranty_until: '2027-03-18',
  maintenance_interval_days: 120,
  next_maintenance_date: '2026-12-18',
  linked_equipment_id: null,
  notes: null,
  days_to_maintenance: 2,
  maintenance_due_soon: true,
  created_at: '2026-12-16T10:02:11.000Z',
  updated_at: '2026-12-16T10:02:11.000Z',
};

const name = { type: 'string', minLength: 2, maxLength: 150, example: 'Split AC 1.5T' };
const category = { type: 'string', enum: [...ASSET_CATEGORIES] };
const status = { type: 'string', enum: [...ALL_ASSET_STATUSES] };
const quantity = { type: 'integer', minimum: 1, maximum: 10000 };
const cost = { type: 'number', minimum: 0, maximum: 9999999999.99, description: 'At most 2 decimals', example: 68000 };
const intervalDays = { type: 'integer', minimum: 1, maximum: 3650 };
const date = (description) => ({ type: 'string', format: 'date', nullable: true, description });
const text = (maxLength) => ({ type: 'string', maxLength, nullable: true });

const optionalFields = {
  location: text(150),
  purchase_date: date('Not in the future'),
  warranty_until: date('Not before purchase_date'),
  next_maintenance_date: date('Not before purchase_date'),
  linked_equipment_id: text(100),
  notes: text(1000),
};

const schemas = {
  Asset: {
    type: 'object',
    properties: {
      asset_id: { type: 'integer' },
      name,
      category,
      quantity,
      location: text(150),
      purchase_date: date(),
      cost,
      status,
      warranty_until: date(),
      maintenance_interval_days: intervalDays,
      next_maintenance_date: date(),
      linked_equipment_id: text(100),
      notes: text(1000),
      days_to_maintenance: {
        type: 'integer',
        nullable: true,
        description: 'Days from today (clinic time) to next_maintenance_date. Negative = overdue, null = no date.',
      },
      maintenance_due_soon: { type: 'boolean', description: 'true when days_to_maintenance is 0 to 7' },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    example: exampleAsset,
  },
  AssetRepair: {
    type: 'object',
    properties: {
      repair_id: { type: 'integer' },
      repair_date: { type: 'string', format: 'date' },
      cost: { type: 'number' },
      vendor: text(150),
      note: text(1000),
      expense_id: { type: 'integer', nullable: true, description: 'The expense it created; null for a zero-cost repair' },
    },
    example: { repair_id: 2, repair_date: '2026-06-10', cost: 1800, vendor: 'FrostCare', note: 'Gas refill', expense_id: 2 },
  },
  AssetDetails: {
    allOf: [
      ref('Asset'),
      {
        type: 'object',
        properties: {
          repairs: { type: 'array', description: 'Newest first', items: ref('AssetRepair') },
          linked_expenses: {
            type: 'array',
            description: 'Every expense with this asset_id, newest first',
            items: {
              type: 'object',
              properties: {
                expense_id: { type: 'integer' },
                title: { type: 'string', example: 'Repair · Split AC 1.5T' },
                category: { type: 'string', example: 'Maintenance' },
                amount: { type: 'number', example: 1800 },
                expense_date: { type: 'string', format: 'date' },
                payment_mode: { type: 'string', enum: [...PAYMENT_MODES] },
              },
            },
          },
        },
      },
    ],
  },
  AssetList: {
    type: 'object',
    properties: {
      assets: { type: 'array', items: ref('Asset') },
      stats: {
        type: 'object',
        description: 'Over all assets, whatever the page or filters',
        properties: {
          total: { type: 'integer' },
          active: { type: 'integer' },
          needs_repair: { type: 'integer', description: 'Every status other than Active and Retired' },
          maintenance_due_this_week: { type: 'integer' },
        },
      },
      pagination,
    },
  },
  CreateAssetRequest: {
    type: 'object',
    required: ['name', 'category'],
    properties: {
      name,
      category,
      quantity: { ...quantity, default: 1 },
      cost: { ...cost, default: 0 },
      status: { ...status, default: ASSET_STATUS.ACTIVE },
      maintenance_interval_days: { ...intervalDays, default: 90 },
      ...optionalFields,
      next_maintenance_date: date(
        'Not before purchase_date. Default: purchase_date (or today) + maintenance_interval_days'
      ),
    },
  },
  UpdateAssetRequest: {
    type: 'object',
    minProperties: 1,
    description: 'Partial update. null clears an optional field.',
    properties: { name, category, quantity, cost, status, maintenance_interval_days: intervalDays, ...optionalFields },
  },
  AssetStatusRequest: { type: 'object', required: ['status'], properties: { status } },
  MaintenanceDoneRequest: {
    type: 'object',
    properties: { date: { type: 'string', format: 'date', description: 'Default: today. Not in the future.' } },
  },
  CreateRepairRequest: {
    type: 'object',
    required: ['cost'],
    properties: {
      repair_date: { type: 'string', format: 'date', description: 'Default: today. Not in the future.' },
      cost: { ...cost, description: 'At most 2 decimals. 0 creates no expense.', example: 1800 },
      vendor: text(150),
      note: text(1000),
      payment_mode: { type: 'string', enum: [...PAYMENT_MODES], default: 'Cash' },
      has_bill: { type: 'boolean', default: false },
      mark_active: { type: 'boolean', default: false, description: 'Set the status to Active, unless it is Retired' },
    },
  },
  RepairResult: {
    type: 'object',
    properties: {
      asset: ref('Asset'),
      repair: ref('AssetRepair'),
      expense: { nullable: true, allOf: [ref('Expense')], description: 'null for a zero-cost repair' },
    },
  },
};

const assetIdParam = params.path('assetId');
const notFoundOrInvalid = { ...authResponses, 404: responseRef('NotFound'), 422: responseRef('ValidationError') };

const paths = {
  '/assets': {
    get: {
      tags: ['Assets'],
      summary: 'List assets',
      description: 'Admin only. `stats` covers all assets, not just the current page or filters.',
      operationId: 'listAssets',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        { name: 'search', in: 'query', description: 'Name, category or location', schema: { type: 'string' } },
        { name: 'category', in: 'query', schema: category },
        { name: 'status', in: 'query', schema: status },
        {
          name: 'maintenance_due',
          in: 'query',
          description: 'true = next maintenance within the next 7 days, today included (overdue assets are not)',
          schema: { type: 'boolean' },
        },
        {
          name: 'sort',
          in: 'query',
          schema: { type: 'string', enum: ['name', 'newest', 'next_maintenance'], default: 'name' },
        },
      ],
      responses: { 200: success('Assets', ref('AssetList')), ...authResponses, 422: responseRef('ValidationError') },
    },
    post: {
      tags: ['Assets'],
      summary: 'Add an asset',
      operationId: 'createAsset',
      security: bearer,
      requestBody: jsonBody('CreateAssetRequest', {
        name: 'Split AC 1.5T',
        category: 'AC',
        quantity: 2,
        location: 'Reception + Room B',
        purchase_date: '2024-03-18',
        cost: 68000,
        warranty_until: '2027-03-18',
        maintenance_interval_days: 120,
        next_maintenance_date: '2026-12-18',
      }),
      responses: { 201: success('Created', ref('Asset')), ...authResponses, 422: responseRef('ValidationError') },
    },
  },
  '/assets/{assetId}': {
    parameters: [assetIdParam],
    get: {
      tags: ['Assets'],
      summary: 'Asset details with repairs and linked expenses',
      operationId: 'getAsset',
      security: bearer,
      responses: { 200: success('Asset', ref('AssetDetails')), ...notFoundOrInvalid },
    },
    put: {
      tags: ['Assets'],
      summary: 'Update an asset',
      description: 'Partial update. Changing maintenance_interval_days does not move next_maintenance_date.',
      operationId: 'updateAsset',
      security: bearer,
      requestBody: jsonBody('UpdateAssetRequest', { location: 'Room B', quantity: 1 }),
      responses: { 200: success('Updated', ref('Asset')), ...notFoundOrInvalid },
    },
  },
  '/assets/{assetId}/status': {
    parameters: [assetIdParam],
    patch: {
      tags: ['Assets'],
      summary: 'Change the status of an asset',
      description: 'Assets are never deleted: set `Retired` instead, so repairs and linked expenses stay intact.',
      operationId: 'setAssetStatus',
      security: bearer,
      requestBody: jsonBody('AssetStatusRequest', { status: 'Needs repair' }),
      responses: { 200: success('Status changed', ref('Asset')), ...notFoundOrInvalid },
    },
  },
  '/assets/{assetId}/maintenance-done': {
    parameters: [assetIdParam],
    post: {
      tags: ['Assets'],
      summary: 'Record completed maintenance',
      description: 'Sets next_maintenance_date to date + maintenance_interval_days. The body is optional.',
      operationId: 'markMaintenanceDone',
      security: bearer,
      requestBody: { ...jsonBody('MaintenanceDoneRequest', {}), required: false },
      responses: { 200: success('Next maintenance scheduled', ref('Asset')), ...notFoundOrInvalid },
    },
  },
  '/assets/{assetId}/repairs': {
    parameters: [assetIdParam],
    post: {
      tags: ['Assets'],
      summary: 'Log a repair and create its expense',
      description:
        'In one transaction, saves the repair and a linked `Maintenance` expense titled `Repair · <asset name>`. ' +
        'A zero-cost repair (e.g. under warranty) creates no expense.',
      operationId: 'logAssetRepair',
      security: bearer,
      requestBody: jsonBody('CreateRepairRequest', {
        cost: 1800,
        vendor: 'FrostCare',
        note: 'Gas refill',
        payment_mode: 'Cash',
        mark_active: true,
      }),
      responses: { 201: success('Repair logged', ref('RepairResult')), ...notFoundOrInvalid },
    },
  },
};

module.exports = { schemas, paths };
