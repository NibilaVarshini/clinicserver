'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, pagination, params, authResponses } = require('../helpers');
const { PAYMENT_MODES, VISIT_TYPES, PAYMENT_SOURCES, CHARGE_STATUSES } = require('../../config/billing');

const TAG = 'Billing';
const money = { type: 'number', minimum: 0, maximum: 9999999999.99, description: 'At most 2 decimals' };
const positive = { ...money, exclusiveMinimum: true, description: 'Greater than 0, at most 2 decimals' };
const mode = { type: 'string', enum: [...PAYMENT_MODES] };
const date = { type: 'string', format: 'date', example: '2026-12-18' };
const timestamp = { type: 'string', format: 'date-time' };
const text = (maxLength, example) => ({ type: 'string', maxLength, nullable: true, example });
const v422 = { 422: responseRef('ValidationError') };
const v404 = { 404: responseRef('NotFound') };

const printTemplateProps = {
  clinic_name: { type: 'string', minLength: 2, maxLength: 150, example: 'PhysioCare Clinic' },
  tagline: text(200, 'Move better. Heal faster.'),
  address: text(500, '12, 4th Cross, Indiranagar, Bengaluru 560038'),
  phone: text(30, '+91 80 4567 8900'),
  email: text(150, 'care@physiocare.in'),
  registration: text(100, 'KA-PHYSIO-2018-044'),
  gstin: text(20, '29ABCDE1234F1Z5'),
  footer_note: text(500, 'This document is computer generated.'),
  gst_rate: { type: 'number', minimum: 0, maximum: 0.5, example: 0.18, description: 'Fraction, e.g. 0.18 for 18%' },
  registration_fee: { ...money, example: 300 },
};

const schemas = {
  PrintTemplate: {
    type: 'object',
    properties: { ...printTemplateProps, updated_at: timestamp },
  },
  UpdatePrintTemplateRequest: {
    type: 'object',
    minProperties: 1,
    description: 'Partial update. An empty string clears a text field.',
    properties: printTemplateProps,
  },

  Charge: {
    type: 'object',
    properties: {
      charge_id: { type: 'integer' },
      patient_id: { type: 'integer' },
      patient_code: { type: 'string', example: 'PT-2026-000007' },
      patient_name: { type: 'string', example: 'Ananya Rao' },
      patient_phone: { type: 'string', nullable: true },
      doctor_id: { type: 'integer', nullable: true },
      doctor_name: { type: 'string', nullable: true },
      treatment: { type: 'string', example: 'Knee rehab — 6 sessions' },
      amount: { ...positive, example: 4500 },
      status: { type: 'string', enum: [...CHARGE_STATUSES] },
      note: { type: 'string', nullable: true },
      payment_id: { type: 'integer', nullable: true, description: 'Set when collected' },
      created_by_name: { type: 'string', nullable: true },
      created_at: timestamp,
      paid_at: { ...timestamp, nullable: true },
      appointment_id: { type: 'integer', nullable: true, description: 'The visit it was raised for' },
      prescription_id: {
        type: 'integer',
        nullable: true,
        description: "The prescription to bill with it: its visit's, else the patient's latest since it was raised",
      },
      prescription_item_count: { type: 'integer', example: 3 },
      prescription_estimate: { ...money, description: 'Sum of the catalogue prices of those medicines (qty 1 each)' },
    },
  },
  ChargeList: {
    type: 'object',
    properties: {
      charges: { type: 'array', items: ref('Charge') },
      stats: {
        type: 'object',
        description: 'Pending dues for the patient when patient_id is given, otherwise for the clinic',
        properties: { pending_count: { type: 'integer' }, pending_total: { type: 'number' } },
      },
      pagination,
    },
  },
  CreateChargeRequest: {
    type: 'object',
    required: ['patient_id', 'treatment', 'amount'],
    properties: {
      patient_id: { type: 'integer', minimum: 1 },
      doctor_id: { type: 'integer', minimum: 1, nullable: true, description: "Default for a doctor: their own profile" },
      appointment_id: { type: 'integer', minimum: 1, nullable: true, description: "The visit it is raised for; must be the patient's" },
      treatment: { type: 'string', minLength: 2, maxLength: 200 },
      amount: positive,
      note: text(1000),
    },
  },

  BillPrint: {
    type: 'object',
    properties: {
      print_job_id: { type: 'integer' },
      copy_no: { type: 'integer', example: 1 },
      reprint: { type: 'boolean' },
      printed_at: timestamp,
      printed_by_name: { type: 'string', nullable: true },
    },
  },
  PaymentItem: {
    type: 'object',
    properties: {
      item_id: { type: 'integer' },
      line_no: { type: 'integer' },
      item_type: { type: 'string', enum: ['consultation', 'registration', 'treatment', 'medicine', 'other'] },
      description: { type: 'string', example: 'Consultation fee' },
      medicine_id: { type: 'integer', nullable: true },
      quantity: { type: 'number', example: 1 },
      unit_price: money,
      amount: { ...money, description: 'quantity × unit_price' },
      gst_applicable: { type: 'boolean', description: 'False for medicines' },
    },
  },
  Payment: {
    type: 'object',
    properties: {
      payment_id: { type: 'integer' },
      bill_no: { type: 'string', example: 'BILL-20261218-001' },
      patient_id: { type: 'integer', nullable: true },
      patient_name: { type: 'string' },
      patient_code: { type: 'string', nullable: true },
      patient_phone: { type: 'string', nullable: true },
      patient_details: { type: 'object', description: 'gender, age, address as shown on the bill' },
      doctor_id: { type: 'integer', nullable: true },
      doctor_name: { type: 'string', nullable: true },
      visit_type: { type: 'string', enum: [...VISIT_TYPES] },
      charge_type: { type: 'string', nullable: true, example: 'Registration fee' },
      fee: money,
      gst_rate: { type: 'number', example: 0.18 },
      cgst: money,
      sgst: money,
      gst: money,
      total: positive,
      mode,
      reference: { type: 'string', nullable: true },
      upi_mobile: { type: 'string', nullable: true },
      note: { type: 'string', nullable: true },
      charge_id: { type: 'integer', nullable: true },
      appointment_id: { type: 'integer', nullable: true },
      source: { type: 'string', enum: [...PAYMENT_SOURCES] },
      clinic_snapshot: { ...ref('PrintTemplate'), description: 'Print header when the bill was made' },
      collected_on: date,
      collected_by_name: { type: 'string', nullable: true },
      collected_at: timestamp,
      refunded_total: money,
    },
  },
  PaymentDetails: {
    allOf: [
      ref('Payment'),
      {
        type: 'object',
        properties: {
          items: { type: 'array', items: ref('PaymentItem'), description: 'Bill lines; empty for single-fee bills' },
          prints: { type: 'array', items: ref('BillPrint') },
        },
      },
    ],
  },
  PaymentList: {
    type: 'object',
    properties: {
      payments: {
        type: 'array',
        items: { allOf: [ref('Payment'), { type: 'object', properties: { print_count: { type: 'integer' } } }] },
      },
      totals: {
        type: 'object',
        description: 'Over every payment matching the filters, not just this page',
        properties: { upi: { type: 'number' }, cash: { type: 'number' }, total: { type: 'number' }, count: { type: 'integer' } },
      },
      pagination,
    },
  },
  CreatePaymentRequest: {
    type: 'object',
    required: ['mode'],
    description:
      'Send patient_id (name, code and phone come from the profile) or patient_name. With charge_id the pending ' +
      'request is marked Paid in the same transaction and fee defaults to its amount; send items instead to bill an ' +
      'edited fee and medicines for it. GST uses the clinic gst_rate. ' +
      'With items the bill is itemised: fee is the sum of the lines and GST is charged on every line except medicines.',
    properties: {
      patient_id: { type: 'integer', minimum: 1 },
      patient_name: { type: 'string', maxLength: 150, description: 'Required without patient_id / charge_id' },
      doctor_id: { type: 'integer', minimum: 1, nullable: true },
      visit_type: { type: 'string', enum: [...VISIT_TYPES], description: "Default 'treatment' with a charge, else 'other'" },
      charge_type: text(100, 'Registration fee'),
      fee: { ...money, description: 'Before GST. Required without charge_id or items.' },
      apply_gst: { type: 'boolean', description: 'Default true for the front desk, false for an admin entry' },
      mode,
      reference: text(100),
      upi_mobile: text(20, '9876501001'),
      note: text(1000),
      charge_id: { type: 'integer', minimum: 1, description: 'May be sent with items' },
      appointment_id: { type: 'integer', minimum: 1, description: "The visit being billed; must be the patient's" },
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: {
          type: 'object',
          required: ['item_type', 'unit_price'],
          properties: {
            item_type: { type: 'string', enum: ['consultation', 'registration', 'treatment', 'medicine', 'other'] },
            description: { type: 'string', maxLength: 200, description: 'Required without medicine_id' },
            medicine_id: { type: 'integer', minimum: 1, description: 'Name is taken from the catalogue' },
            quantity: { type: 'number', exclusiveMinimum: 0, default: 1 },
            unit_price: money,
          },
        },
      },
      patient_details: {
        type: 'object',
        properties: { gender: { type: 'string' }, age: { type: 'string' }, address: { type: 'string' } },
      },
    },
  },
  PrintResult: {
    type: 'object',
    properties: { print: ref('BillPrint'), prints: { type: 'array', items: ref('BillPrint') } },
  },

  Refund: {
    type: 'object',
    properties: {
      refund_id: { type: 'integer' },
      payment_id: { type: 'integer', nullable: true },
      bill_no: { type: 'string', nullable: true },
      patient_name: { type: 'string' },
      amount: positive,
      mode,
      reason: { type: 'string' },
      refund_date: date,
      recorded_by_name: { type: 'string', nullable: true },
      created_at: timestamp,
    },
  },
  RefundList: {
    type: 'object',
    properties: {
      refunds: { type: 'array', items: ref('Refund') },
      totals: { type: 'object', properties: { count: { type: 'integer' }, total: { type: 'number' } } },
      pagination,
    },
  },
  CreateRefundRequest: {
    type: 'object',
    required: ['amount', 'reason'],
    properties: {
      payment_id: { type: 'integer', minimum: 1, description: 'Refunds on a payment may not exceed its total' },
      patient_name: { type: 'string', maxLength: 150, description: 'Required without payment_id' },
      amount: positive,
      reason: { type: 'string', minLength: 2, maxLength: 500 },
      mode: { ...mode, description: "Default: the payment's mode, or Cash" },
    },
  },

  CashClosing: {
    type: 'object',
    properties: {
      closing_date: date,
      opening_cash: { ...money, description: "Previous closing's counted cash" },
      cash_collected: money,
      cash_refunded: money,
      upi_total: money,
      expected_cash: { ...money, description: 'opening + collected − refunded (cash)' },
      counted_cash: { ...money, nullable: true },
      difference: { type: 'number', nullable: true, description: 'counted − expected' },
      notes: { type: 'string', nullable: true },
      closed: { type: 'boolean' },
      closed_at: { ...timestamp, nullable: true },
      closed_by_name: { type: 'string', nullable: true },
    },
  },
  CloseCashRequest: {
    type: 'object',
    required: ['counted_cash'],
    properties: { counted_cash: money, notes: text(1000) },
  },

  IncomeReport: {
    type: 'object',
    properties: {
      months: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            month: { type: 'string', example: '2026-12' },
            label: { type: 'string', example: 'Dec' },
            income: { type: 'number', description: 'payments − refunds + other income' },
            expenses: { type: 'number' },
            payments: { type: 'number' },
            refunds: { type: 'number' },
            other_income: { type: 'number' },
          },
        },
      },
    },
  },
  AddIncomeRequest: {
    type: 'object',
    required: ['label', 'amount'],
    properties: {
      label: { type: 'string', minLength: 2, maxLength: 150 },
      amount: positive,
      income_date: { ...date, description: 'Default: today. Not in the future.' },
    },
  },
};

const op = (summary, operationId, description, extra) => ({ tags: [TAG], summary, operationId, description, security: bearer, ...extra });
const q = (name, schema, description) => ({ name, in: 'query', schema, description });

const paths = {
  '/settings/print-template': {
    get: op('Print template and billing defaults', 'getPrintTemplate', 'Any staff role.', {
      responses: { 200: success('Template', ref('PrintTemplate')), ...authResponses },
    }),
    put: op('Update the print template', 'updatePrintTemplate', 'Admin only. Logged in the access log.', {
      requestBody: jsonBody('UpdatePrintTemplateRequest', { gstin: '29ABCDE1234F1Z5' }),
      responses: { 200: success('Updated', ref('PrintTemplate')), ...authResponses, ...v422 },
    }),
  },
  '/charges': {
    get: op('List payment requests (dues)', 'listCharges', 'Admin, Receptionist or Doctor. Newest first.', {
      parameters: [
        params.page,
        params.limit,
        q('patient_id', { type: 'integer', minimum: 1 }),
        q('doctor_id', { type: 'integer', minimum: 1 }),
        q('status', { type: 'string', enum: [...CHARGE_STATUSES] }),
      ],
      responses: { 200: success('Payment requests', ref('ChargeList')), ...authResponses, ...v422 },
    }),
    post: op('Raise a payment request', 'createCharge', 'Admin, Receptionist or Doctor.', {
      requestBody: jsonBody('CreateChargeRequest', { patient_id: 7, treatment: 'Knee rehab — 6 sessions', amount: 4500 }),
      responses: { 201: success('Created', ref('Charge')), ...authResponses, ...v422 },
    }),
  },
  '/charges/{chargeId}': {
    parameters: [params.path('chargeId')],
    get: op('Payment request', 'getCharge', undefined, {
      responses: { 200: success('Payment request', ref('Charge')), ...authResponses, ...v404, ...v422 },
    }),
  },
  '/charges/{chargeId}/cancel': {
    parameters: [params.path('chargeId')],
    patch: op('Cancel a pending payment request', 'cancelCharge', 'Admin only.', {
      responses: {
        200: success('Cancelled', ref('Charge')),
        ...authResponses,
        ...v404,
        409: errorResponse('Not pending', { success: false, message: 'Only a pending payment request can be cancelled (this one is Paid)', errors: [] }),
      },
    }),
  },
  '/payments': {
    get: op('List payments', 'listPayments', 'Admin or Receptionist. Newest first, with totals over the filters.', {
      parameters: [
        params.page,
        params.limit,
        params.date('date', 'Collected on this clinic date'),
        params.date('from_date', 'Collected on or after'),
        params.date('to_date', 'Collected on or before'),
        q('mode', mode),
        q('patient_id', { type: 'integer', minimum: 1 }),
        q('source', { type: 'string', enum: [...PAYMENT_SOURCES] }),
        q('search', { type: 'string' }, 'Patient name or code, or bill number'),
      ],
      responses: { 200: success('Payments', ref('PaymentList')), ...authResponses, ...v422 },
    }),
    post: op('Record a payment (makes a bill)', 'createPayment', 'Admin or Receptionist. Bill numbers are BILL-YYYYMMDD-NNN per clinic day.', {
      requestBody: jsonBody('CreatePaymentRequest', {
        patient_id: 7,
        visit_type: 'new',
        charge_type: 'Registration fee',
        fee: 300,
        mode: 'UPI',
        upi_mobile: '9876501001',
      }),
      responses: {
        201: success('Recorded', ref('PaymentDetails')),
        ...authResponses,
        409: errorResponse('The payment request is not pending', { success: false, message: 'This payment request is already paid', errors: [] }),
        ...v422,
      },
    }),
  },
  '/payments/{paymentId}': {
    parameters: [params.path('paymentId')],
    get: op('Payment with its bill copies', 'getPayment', undefined, {
      responses: { 200: success('Payment', ref('PaymentDetails')), ...authResponses, ...v404, ...v422 },
    }),
  },
  '/payments/{paymentId}/prints': {
    parameters: [params.path('paymentId')],
    post: op('Log a printed bill copy', 'addBillPrint', 'Copy 2 onwards is a reprint unless `reprint` is sent.', {
      requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { reprint: { type: 'boolean' } } } } } },
      responses: { 201: success('Logged', ref('PrintResult')), ...authResponses, ...v404 },
    }),
  },
  '/refunds': {
    get: op('List refunds', 'listRefunds', 'Admin only.', {
      parameters: [
        params.page,
        params.limit,
        params.date('from_date', 'On or after'),
        params.date('to_date', 'On or before'),
        q('payment_id', { type: 'integer', minimum: 1 }),
      ],
      responses: { 200: success('Refunds', ref('RefundList')), ...authResponses, ...v422 },
    }),
    post: op('Record a refund', 'createRefund', 'Admin only. Over-refunding a payment is a 422 on amount.', {
      requestBody: jsonBody('CreateRefundRequest', { payment_id: 12, amount: 300, reason: 'Session cancelled' }),
      responses: { 201: success('Recorded', ref('Refund')), ...authResponses, ...v422 },
    }),
  },
  '/cash-closings': {
    get: op('Closed days', 'listCashClosings', 'Admin only. Newest first.', {
      parameters: [params.page, params.limit],
      responses: {
        200: success('Closings', { type: 'object', properties: { closings: { type: 'array', items: ref('CashClosing') }, pagination } }),
        ...authResponses,
      },
    }),
    post: op("Close today's cash", 'closeCash', 'Admin only. A day can be closed once.', {
      requestBody: jsonBody('CloseCashRequest', { counted_cash: 11200, notes: 'All good' }),
      responses: {
        201: success('Closed', ref('CashClosing')),
        ...authResponses,
        409: errorResponse('Already closed', { success: false, message: 'Today has already been closed', errors: [] }),
        ...v422,
      },
    }),
  },
  '/cash-closings/today': {
    get: op("Today's cash position", 'getTodayCashClosing', 'Admin only. Live totals until the day is closed.', {
      responses: { 200: success('Today', ref('CashClosing')), ...authResponses },
    }),
  },
  '/reports/income': {
    get: op('Monthly income and expenses', 'getIncomeReport', 'Admin only. Oldest month first.', {
      parameters: [q('months', { type: 'integer', minimum: 1, maximum: 24, default: 6 })],
      responses: { 200: success('Report', ref('IncomeReport')), ...authResponses, ...v422 },
    }),
    post: op('Add other income', 'addIncome', 'Admin only. Income that is not a patient payment.', {
      requestBody: jsonBody('AddIncomeRequest', { label: 'Workshop fee', amount: 5000 }),
      responses: { 201: success('Added'), ...authResponses, ...v422 },
    }),
  },
};

module.exports = { schemas, paths };
