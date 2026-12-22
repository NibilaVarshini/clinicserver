'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, pagination, params, authResponses, fields } = require('../helpers');
const {
  PRINT_DOCUMENT_TYPES,
  PRINT_DOCUMENT_TYPE_IDS,
  EMPLOYEE_CATEGORIES,
  EMPLOYEE_STATUSES,
  PLAN_STATUSES,
  AUDIT_TYPES,
} = require('../../config/billing');

const ADMIN_OPS = ['Admin operations'];
const PLANS = ['Treatment plans'];
const date = { type: 'string', format: 'date', example: '2026-12-18' };
const money = { type: 'number', minimum: 0, example: 1200 };
const nullableText = (maxLength) => ({ type: 'string', maxLength, nullable: true });

const errors = { ...authResponses, 422: responseRef('ValidationError') };
const withNotFound = { ...errors, 404: responseRef('NotFound') };

const schemas = {
  AccessLog: {
    type: 'object',
    properties: {
      log_id: { type: 'integer' },
      log_type: { type: 'string', enum: [...AUDIT_TYPES] },
      label: { type: 'string', example: 'Opened patient Ananya Rao' },
      entity_type: { type: 'string', nullable: true },
      entity_id: { type: 'integer', nullable: true },
      user_name: { type: 'string', nullable: true },
      created_at: fields.timestamp,
    },
  },
  AdminDashboard: {
    type: 'object',
    properties: {
      date,
      today_appointments: { type: 'integer', description: 'Not cancelled or rescheduled' },
      today_collection_upi: money,
      today_collection_cash: money,
      dues_pending_total: money,
      dues_pending_count: { type: 'integer' },
      maintenance_due_this_week: { type: 'integer' },
      asset_count: { type: 'integer', description: 'Assets not retired' },
      employee_count: { type: 'integer', description: 'Active employee records' },
      month_expenses: money,
      recent_access_logs: { type: 'array', items: ref('AccessLog') },
    },
  },
  PatientOverviewRow: {
    type: 'object',
    properties: {
      patient_id: { type: 'integer' },
      patient_code: { type: 'string', example: 'PT-2026-000007' },
      full_name: fields.fullName,
      phone: fields.phone,
      is_active: { type: 'boolean' },
      last_visit: { ...date, nullable: true },
      active_treatment: { type: 'string', nullable: true, example: 'Knee rehab — 6/12 sessions' },
      dues: money,
    },
  },
  PatientOverview: {
    type: 'object',
    properties: {
      patients: { type: 'array', items: ref('PatientOverviewRow') },
      stats: {
        type: 'object',
        properties: {
          total: { type: 'integer' },
          active: { type: 'integer' },
          active_treatments: { type: 'integer' },
          with_dues: { type: 'integer' },
          dues_total: money,
        },
      },
      pagination,
    },
  },
  PatientAdminRecord: {
    allOf: [
      ref('PatientOverviewRow'),
      {
        type: 'object',
        properties: {
          email: fields.email,
          date_of_birth: { ...date, nullable: true },
          gender: { type: 'string', nullable: true },
          blood_group: { type: 'string', nullable: true },
          address: { type: 'string', nullable: true },
          emergency_contact_name: { type: 'string', nullable: true },
          emergency_contact_phone: { type: 'string', nullable: true },
          assigned_doctor: { type: 'string', nullable: true, description: 'Doctor of the latest appointment' },
          recent_appointments: { type: 'array', items: { type: 'object' } },
          prescriptions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prescription_id: { type: 'integer' },
                prescribed_date: date,
                version: { type: 'integer' },
                doctor_name: { type: 'string' },
                summary: { type: 'string', nullable: true, description: 'Medicine names' },
              },
            },
          },
          charges: { type: 'array', items: { type: 'object' } },
        },
      },
    ],
  },
  PrintDocumentType: {
    type: 'object',
    properties: { id: { type: 'string', enum: [...PRINT_DOCUMENT_TYPE_IDS] }, label: { type: 'string' }, description: { type: 'string' } },
  },
  PrintJob: {
    type: 'object',
    properties: {
      print_job_id: { type: 'integer' },
      document_type: { type: 'string', enum: [...PRINT_DOCUMENT_TYPE_IDS] },
      document_label: { type: 'string', example: 'Prescription' },
      entity_label: { type: 'string', example: 'Ananya Rao' },
      payment_id: { type: 'integer', nullable: true },
      bill_no: { type: 'string', nullable: true },
      copy_no: { type: 'integer' },
      reprint: { type: 'boolean' },
      printed_by_name: { type: 'string', nullable: true },
      printed_at: fields.timestamp,
    },
  },
  CreatePrintJobRequest: {
    type: 'object',
    required: ['document_type', 'entity_label'],
    properties: {
      document_type: { type: 'string', enum: [...PRINT_DOCUMENT_TYPE_IDS] },
      entity_label: { type: 'string', maxLength: 200 },
      reprint: { type: 'boolean', default: false },
    },
  },
  Employee: {
    type: 'object',
    properties: {
      employee_id: { type: 'integer' },
      full_name: fields.fullName,
      date_of_birth: { ...date, nullable: true },
      gender: { type: 'string', nullable: true },
      contact: { type: 'string', nullable: true },
      category: { type: 'string', enum: [...EMPLOYEE_CATEGORIES] },
      role_label: { type: 'string', nullable: true, example: 'Front desk' },
      salary: { ...money, nullable: true, description: 'Employee / Temp' },
      stipend: { ...money, nullable: true, description: 'Intern' },
      shift: { type: 'string', nullable: true, example: 'Morning' },
      joined_on: { ...date, nullable: true },
      status: { type: 'string', enum: [...EMPLOYEE_STATUSES] },
      created_at: fields.timestamp,
      updated_at: fields.timestamp,
    },
  },
  EmployeeRequest: {
    type: 'object',
    description: 'POST requires full_name. PUT is a partial update (at least one field). An intern gets a stipend, others a salary.',
    properties: {
      full_name: fields.fullName,
      category: { type: 'string', enum: [...EMPLOYEE_CATEGORIES], default: 'Employee' },
      status: { type: 'string', enum: [...EMPLOYEE_STATUSES], description: 'PUT only' },
      date_of_birth: { ...date, nullable: true },
      gender: { type: 'string', enum: ['Male', 'Female', 'Other'], nullable: true },
      contact: { ...fields.phone, nullable: true },
      role_label: nullableText(100),
      salary: { ...money, nullable: true },
      stipend: { ...money, nullable: true },
      shift: nullableText(50),
      joined_on: { ...date, description: "Default: today's clinic date. Not in the future." },
    },
  },
  TreatmentPlan: {
    type: 'object',
    properties: {
      plan_id: { type: 'integer' },
      patient_id: { type: 'integer' },
      patient_code: { type: 'string' },
      patient_name: { type: 'string' },
      doctor_id: { type: 'integer', nullable: true },
      doctor_name: { type: 'string', nullable: true },
      title: { type: 'string', example: 'ACL rehab — phase 2' },
      start_date: date,
      total_sessions: { type: 'integer', example: 12 },
      completed_sessions: { type: 'integer', example: 5 },
      frequency: { type: 'string', nullable: true, example: '3 sessions / week' },
      status: { type: 'string', enum: [...PLAN_STATUSES] },
      exercises: {
        type: 'array',
        items: {
          type: 'object',
          properties: { name: { type: 'string' }, reps: { type: 'string', nullable: true }, instructions: { type: 'string', nullable: true } },
        },
      },
      progress: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            session: { type: 'integer' },
            date,
            note: { type: 'string', nullable: true },
            pain_score: { type: 'integer', minimum: 0, maximum: 10, nullable: true },
            recorded_by: { type: 'integer' },
            recorded_by_name: { type: 'string', nullable: true, description: 'null for sessions recorded before names were saved' },
            recorded_by_role: { type: 'string', nullable: true, example: 'Nurse' },
          },
        },
      },
      notes: { type: 'string', nullable: true },
      created_at: fields.timestamp,
      updated_at: fields.timestamp,
    },
  },
  TreatmentPlanRequest: {
    type: 'object',
    description:
      'POST requires patient_id, title and total_sessions. A doctor creating a plan is always its doctor. ' +
      'PUT is a partial update and may also set completed_sessions (not above total) and status.',
    properties: {
      patient_id: { type: 'integer', minimum: 1 },
      doctor_id: { type: 'integer', minimum: 1, nullable: true },
      title: { type: 'string', minLength: 2, maxLength: 150 },
      start_date: { ...date, description: "Default: today's clinic date" },
      total_sessions: { type: 'integer', minimum: 1, maximum: 500 },
      completed_sessions: { type: 'integer', minimum: 0, description: 'PUT only' },
      status: { type: 'string', enum: [...PLAN_STATUSES], description: 'PUT only' },
      frequency: nullableText(100),
      exercises: { type: 'array', maxItems: 50, items: { type: 'object', required: ['name'] } },
      notes: nullableText(1000),
    },
  },
};

const page = [params.page, params.limit];

const paths = {
  '/admin/dashboard': {
    get: {
      tags: ADMIN_OPS,
      summary: "Today's clinic figures for the admin dashboard",
      operationId: 'getAdminDashboard',
      security: bearer,
      responses: { 200: success('Dashboard', ref('AdminDashboard')), ...authResponses },
    },
  },
  '/admin/access-logs': {
    get: {
      tags: ADMIN_OPS,
      summary: 'Access and activity log, newest first',
      operationId: 'listAccessLogs',
      security: bearer,
      parameters: [
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
        { name: 'type', in: 'query', schema: { type: 'string', enum: [...AUDIT_TYPES] } },
      ],
      responses: {
        200: success('Logs', { type: 'object', properties: { logs: { type: 'array', items: ref('AccessLog') } } }),
        ...errors,
      },
    },
  },
  '/admin/patients/overview': {
    get: {
      tags: ADMIN_OPS,
      summary: 'Patients with last visit, active treatment plan and pending dues',
      description: '`stats` covers all patients, not just the page or search.',
      operationId: 'getPatientsOverview',
      security: bearer,
      parameters: [...page, { name: 'search', in: 'query', description: 'Name, patient code or phone', schema: { type: 'string' } }],
      responses: { 200: success('Overview', ref('PatientOverview')), ...errors },
    },
  },
  '/admin/patients/{patientId}/record': {
    parameters: [params.path('patientId')],
    get: {
      tags: ADMIN_OPS,
      summary: "A patient's admin record",
      description: 'Profile, recent appointments and prescriptions, charges and dues. Opening it writes an access log entry.',
      operationId: 'getPatientAdminRecord',
      security: bearer,
      responses: { 200: success('Record', ref('PatientAdminRecord')), ...withNotFound },
    },
  },
  '/print-jobs/document-types': {
    get: {
      tags: ADMIN_OPS,
      summary: 'Printable document types',
      operationId: 'listPrintDocumentTypes',
      security: bearer,
      responses: {
        200: success(
          'Types',
          { type: 'object', properties: { document_types: { type: 'array', items: ref('PrintDocumentType') } } },
          { example: { success: true, message: 'Document types fetched successfully', data: { document_types: PRINT_DOCUMENT_TYPES } } }
        ),
        ...authResponses,
      },
    },
  },
  '/print-jobs': {
    get: {
      tags: ADMIN_OPS,
      summary: 'Print history, newest first',
      description: 'Includes bill copies printed at the front desk (with bill_no).',
      operationId: 'listPrintJobs',
      security: bearer,
      parameters: [...page, { name: 'document_type', in: 'query', schema: { type: 'string', enum: [...PRINT_DOCUMENT_TYPE_IDS] } }],
      responses: {
        200: success('Print jobs', {
          type: 'object',
          properties: { print_jobs: { type: 'array', items: ref('PrintJob') }, pagination },
        }),
        ...errors,
      },
    },
    post: {
      tags: ADMIN_OPS,
      summary: 'Log a printed document',
      operationId: 'createPrintJob',
      security: bearer,
      requestBody: jsonBody('CreatePrintJobRequest', { document_type: 'prescription', entity_label: 'Ananya Rao', reprint: false }),
      responses: { 201: success('Logged', ref('PrintJob')), ...errors },
    },
  },
  '/employees': {
    get: {
      tags: ADMIN_OPS,
      summary: 'Employee records',
      description: '`stats` covers all employees.',
      operationId: 'listEmployees',
      security: bearer,
      parameters: [
        ...page,
        { name: 'search', in: 'query', description: 'Name, contact or role', schema: { type: 'string' } },
        { name: 'category', in: 'query', schema: { type: 'string', enum: [...EMPLOYEE_CATEGORIES] } },
        { name: 'status', in: 'query', schema: { type: 'string', enum: [...EMPLOYEE_STATUSES] } },
      ],
      responses: {
        200: success('Employees', {
          type: 'object',
          properties: {
            employees: { type: 'array', items: ref('Employee') },
            stats: {
              type: 'object',
              properties: {
                total: { type: 'integer' },
                employee: { type: 'integer' },
                intern: { type: 'integer' },
                temp: { type: 'integer' },
                active: { type: 'integer' },
              },
            },
            pagination,
          },
        }),
        ...errors,
      },
    },
    post: {
      tags: ADMIN_OPS,
      summary: 'Add an employee record',
      operationId: 'createEmployee',
      security: bearer,
      requestBody: jsonBody('EmployeeRequest', {
        full_name: 'Lakshmi Devi',
        category: 'Employee',
        role_label: 'Front desk',
        salary: 28000,
        shift: 'Morning',
        contact: '9876511001',
      }),
      responses: { 201: success('Created', ref('Employee')), ...errors },
    },
  },
  '/employees/{employeeId}': {
    parameters: [params.path('employeeId')],
    get: {
      tags: ADMIN_OPS,
      summary: 'One employee record',
      operationId: 'getEmployee',
      security: bearer,
      responses: { 200: success('Employee', ref('Employee')), ...withNotFound },
    },
    put: {
      tags: ADMIN_OPS,
      summary: 'Update an employee record',
      operationId: 'updateEmployee',
      security: bearer,
      requestBody: jsonBody('EmployeeRequest', { status: 'Inactive' }),
      responses: { 200: success('Updated', ref('Employee')), ...withNotFound },
    },
  },
  '/treatment-plans': {
    get: {
      tags: PLANS,
      summary: 'Treatment plans',
      description: 'Any signed-in role. A patient always gets only their own plans (patient_id is ignored). Active plans first.',
      operationId: 'listTreatmentPlans',
      security: bearer,
      parameters: [
        { name: 'patient_id', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'doctor_id', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'status', in: 'query', schema: { type: 'string', enum: [...PLAN_STATUSES] } },
      ],
      responses: {
        200: success('Plans', { type: 'object', properties: { treatment_plans: { type: 'array', items: ref('TreatmentPlan') } } }),
        ...errors,
      },
    },
    post: {
      tags: PLANS,
      summary: 'Create a treatment plan (Admin, Doctor)',
      operationId: 'createTreatmentPlan',
      security: bearer,
      requestBody: jsonBody('TreatmentPlanRequest', {
        patient_id: 7,
        title: 'ACL rehab — phase 2',
        total_sessions: 12,
        frequency: '3 sessions / week',
        exercises: [{ name: 'Quad sets', reps: '3 × 10', instructions: 'Hold 5 seconds each' }],
      }),
      responses: { 201: success('Created', ref('TreatmentPlan')), ...errors, 400: responseRef('BadRequest') },
    },
  },
  '/treatment-plans/{planId}': {
    parameters: [params.path('planId')],
    get: {
      tags: PLANS,
      summary: 'One treatment plan',
      description: "A patient asking for someone else's plan gets 404.",
      operationId: 'getTreatmentPlan',
      security: bearer,
      responses: { 200: success('Plan', ref('TreatmentPlan')), ...withNotFound },
    },
    put: {
      tags: PLANS,
      summary: 'Update a treatment plan (Admin, Doctor)',
      operationId: 'updateTreatmentPlan',
      security: bearer,
      requestBody: jsonBody('TreatmentPlanRequest', { status: 'cancelled' }),
      responses: { 200: success('Updated', ref('TreatmentPlan')), ...withNotFound, 400: responseRef('BadRequest') },
    },
  },
  '/treatment-plans/{planId}/progress': {
    parameters: [params.path('planId')],
    post: {
      tags: PLANS,
      summary: 'Record a session (Admin, Doctor, Nurse)',
      description:
        'Appends to progress (with the recorder\'s name and role) and counts the session. ' +
        'The last session marks the plan completed. Nurses record the day\'s session; only Admin / Doctor create or edit plans.',
      operationId: 'recordTreatmentSession',
      security: bearer,
      requestBody: {
        required: false,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                date: { ...date, description: "Default: today. Not in the future." },
                note: nullableText(500),
                pain_score: { type: 'integer', minimum: 0, maximum: 10, nullable: true },
              },
            },
            example: { note: 'Full range of motion', pain_score: 3 },
          },
        },
      },
      responses: {
        201: success('Recorded', ref('TreatmentPlan')),
        ...withNotFound,
        409: errorResponse('The plan is not active or all its sessions are done', {
          success: false,
          message: 'All sessions of this plan are already done',
          errors: [],
        }),
      },
    },
  },
};

module.exports = { schemas, paths };
