'use strict';

const {
  ref,
  responseRef,
  bearer,
  success,
  jsonBody,
  errorResponse,
  pagination,
  params,
  authResponses,
} = require('../helpers');
const { ALL_STATUSES } = require('../../config/appointment-status');

const time = { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', example: '09:00' };
const statusSchema = { type: 'string', enum: ALL_STATUSES };

const exampleAppointment = {
  appointment_id: 41,
  appointment_date: '2026-12-21',
  start_time: '09:00',
  end_time: '09:30',
  appointment_reason: 'Back pain',
  appointment_type: 'Initial Consultation',
  status: 'Booked',
  patient: { patient_id: 10, patient_code: 'PT-2026-000010', full_name: 'John David', phone: '9876543210' },
  doctor: { doctor_id: 5, full_name: 'Dr. Arjun Rao', specialization: 'Sports Physiotherapy' },
  booked_by: 12,
  cancellation_reason: null,
  cancelled_at: null,
  created_at: '2026-12-15T04:30:00.000Z',
  updated_at: '2026-12-15T04:30:00.000Z',
};

const slotTaken = errorResponse('Slot taken (double booking prevented), or patient already booked at that time', {
  success: false,
  message: 'The selected appointment slot is no longer available',
  errors: [{ field: 'start_time', message: 'This doctor already has an appointment at this time' }],
});

const schemas = {
  Appointment: {
    type: 'object',
    properties: {
      appointment_id: { type: 'integer' },
      appointment_date: { type: 'string', format: 'date' },
      start_time: time,
      end_time: { ...time, example: '09:30' },
      appointment_reason: { type: 'string', nullable: true },
      appointment_type: { type: 'string', nullable: true },
      status: statusSchema,
      queue_number: {
        type: 'integer',
        nullable: true,
        example: 3,
        description: 'Queue position for the doctor that day (1, 2, 3 ...), set at check-in; null before',
      },
      patient: {
        type: 'object',
        properties: {
          patient_id: { type: 'integer' },
          patient_code: { type: 'string' },
          full_name: { type: 'string' },
          phone: { type: 'string' },
        },
      },
      doctor: {
        type: 'object',
        properties: {
          doctor_id: { type: 'integer' },
          full_name: { type: 'string' },
          specialization: { type: 'string' },
        },
      },
      booked_by: { type: 'integer', nullable: true, description: 'user_id of whoever booked it' },
      cancellation_reason: { type: 'string', nullable: true },
      cancelled_at: { type: 'string', format: 'date-time', nullable: true },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    example: exampleAppointment,
  },
  StatusHistoryEntry: {
    type: 'object',
    properties: {
      history_id: { type: 'integer' },
      old_status: { ...statusSchema, nullable: true },
      new_status: statusSchema,
      remarks: { type: 'string', nullable: true },
      changed_at: { type: 'string', format: 'date-time' },
      changed_by: { type: 'integer', nullable: true },
      changed_by_name: { type: 'string', nullable: true },
    },
  },
  RescheduleHistoryEntry: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      old_appointment_date: { type: 'string', format: 'date' },
      old_start_time: time,
      old_end_time: time,
      new_appointment_date: { type: 'string', format: 'date' },
      new_start_time: time,
      new_end_time: time,
      reason: { type: 'string', nullable: true },
      changed_by: { type: 'integer' },
      changed_by_name: { type: 'string' },
      created_at: { type: 'string', format: 'date-time' },
    },
  },
  AppointmentDetails: {
    description:
      'Appointment with more patient fields (email, gender, date_of_birth), more doctor fields ' +
      '(qualification, experience_years, consultation_fee, profile_image), booking details and full history.',
    allOf: [
      ref('Appointment'),
      {
        type: 'object',
        properties: {
          booked_by: {
            type: 'object',
            nullable: true,
            properties: { user_id: { type: 'integer' }, full_name: { type: 'string' } },
          },
          status_history: { type: 'array', items: ref('StatusHistoryEntry') },
          reschedule_history: { type: 'array', items: ref('RescheduleHistoryEntry') },
          consultation: {
            type: 'object',
            nullable: true,
            description: 'The consultation recorded for this appointment (patients see it only once Completed)',
            properties: { consultation_id: { type: 'integer' }, status: { type: 'string' } },
          },
          vitals: {
            allOf: [ref('AppointmentVitals')],
            nullable: true,
            description:
              'Latest vitals for this appointment (recorded by the nurse, or with the consultation). ' +
              'null when none. Patients see them only once the consultation is Completed.',
          },
        },
      },
    ],
  },
  AppointmentVitalsRequest: {
    type: 'object',
    minProperties: 1,
    description: 'At least one vital. Fields not sent are kept; an empty string or null clears a value.',
    properties: {
      blood_pressure: { type: 'string', pattern: '^\\d{2,3}/\\d{2,3}$', nullable: true, example: '120/80' },
      pulse_rate: { type: 'number', minimum: 20, maximum: 250, nullable: true, description: 'beats per minute' },
      temperature: { type: 'number', minimum: 30, maximum: 45, nullable: true, description: '°C' },
      weight: { type: 'number', minimum: 0.5, maximum: 500, nullable: true, description: 'kg' },
      height: { type: 'number', minimum: 20, maximum: 272, nullable: true, description: 'cm' },
      pain_level: { type: 'integer', minimum: 0, maximum: 10, nullable: true, description: '0 (none) – 10 (worst)' },
    },
  },
  AppointmentVitals: {
    type: 'object',
    properties: {
      blood_pressure: { type: 'string', nullable: true },
      pulse_rate: { type: 'number', nullable: true },
      temperature: { type: 'number', nullable: true },
      weight: { type: 'number', nullable: true },
      height: { type: 'number', nullable: true },
      pain_level: { type: 'integer', nullable: true },
      recorded_at: { type: 'string', format: 'date-time' },
      recorded_by_name: { type: 'string', nullable: true, description: 'null for rows recorded before the Nurse role' },
    },
    example: {
      blood_pressure: '120/80',
      pulse_rate: 72,
      temperature: 36.8,
      weight: 64,
      height: 168,
      pain_level: 4,
      recorded_at: '2026-12-18T09:12:00',
      recorded_by_name: 'Priya N',
    },
  },
  AppointmentList: {
    type: 'object',
    properties: { appointments: { type: 'array', items: ref('Appointment') }, pagination },
  },
  BookAppointmentRequest: {
    type: 'object',
    required: ['doctor_id'],
    properties: {
      patient_id: {
        type: 'integer',
        description: 'Required for Admin / Receptionist. Ignored for a Patient, who always books for themselves.',
      },
      doctor_id: { type: 'integer' },
      walk_in: {
        type: 'boolean',
        description:
          'Admin / Receptionist only (a Patient gets 403). Books at the current clinic date and time for one slot ' +
          'and checks the patient in (status `Checked In`, appointment_type `Walk-in`); appointment_date, ' +
          'start_time and end_time are then ignored, and the patient gets the next queue number. Refused when the ' +
          'doctor is off duty right now.',
      },
      appointment_date: { type: 'string', format: 'date', description: 'Required unless walk_in is true' },
      start_time: { ...time, description: 'Required unless walk_in is true' },
      end_time: { ...time, example: '09:30', description: 'Defaults to start_time + APPOINTMENT_SLOT_MINUTES' },
      appointment_reason: { type: 'string', maxLength: 1000 },
      appointment_type: { type: 'string', maxLength: 50, example: 'Initial Consultation' },
    },
  },
  RescheduleRequest: {
    type: 'object',
    required: ['appointment_date', 'start_time'],
    properties: {
      appointment_date: { type: 'string', format: 'date' },
      start_time: time,
      end_time: { ...time, description: 'Defaults to start_time + APPOINTMENT_SLOT_MINUTES' },
      reason: { type: 'string', maxLength: 500 },
    },
  },
  CancelRequest: {
    type: 'object',
    required: ['cancellation_reason'],
    properties: { cancellation_reason: { type: 'string', minLength: 3, maxLength: 500 } },
  },
  AppointmentStatusRequest: {
    type: 'object',
    required: ['status'],
    properties: {
      status: statusSchema,
      remarks: { type: 'string', maxLength: 500, description: 'Required for an Admin override' },
    },
  },
};

const appointmentIdParam = params.path('appointmentId');
const statusParam = { name: 'status', in: 'query', schema: statusSchema };
const notFoundOrScope = { 404: responseRef('NotFound') };

const paths = {
  '/appointments': {
    post: {
      tags: ['Appointments'],
      summary: 'Book an appointment (Patient, Receptionist, Admin)',
      description:
        'Runs in one transaction: patient and doctor must be active; the date may not be in the past or a holiday; ' +
        'the time must lie within the doctor\'s working hours; the patient may not already be booked then. ' +
        'Several patients may book the same doctor at the same time: they are seen in check-in queue order. ' +
        'The new appointment is `Booked`; with `walk_in` (staff) it starts now, is `Checked In` and gets a queue number.',
      operationId: 'bookAppointment',
      security: bearer,
      requestBody: jsonBody('BookAppointmentRequest', {
        patient_id: 10,
        doctor_id: 5,
        appointment_date: '2026-12-21',
        start_time: '09:00',
        end_time: '09:30',
        appointment_reason: 'Back pain',
        appointment_type: 'Initial Consultation',
      }),
      responses: {
        201: success('Booked', ref('AppointmentDetails')),
        400: errorResponse('Past date, holiday or outside working hours', {
          success: false,
          message: 'The doctor is not available at the requested time',
          errors: [{ field: 'start_time', message: "Outside the doctor's working hours for this day" }],
        }),
        ...authResponses,
        404: responseRef('NotFound'),
        409: slotTaken,
        422: responseRef('ValidationError'),
      },
    },
    get: {
      tags: ['Appointments'],
      summary: 'List all appointments (Admin, Receptionist, Nurse)',
      operationId: 'listAppointments',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        { name: 'patient_id', in: 'query', schema: { type: 'integer' } },
        { name: 'doctor_id', in: 'query', schema: { type: 'integer' } },
        params.date('appointment_date', 'Exact date'),
        params.date('from_date', 'On or after'),
        params.date('to_date', 'On or before'),
        statusParam,
        { name: 'appointment_type', in: 'query', schema: { type: 'string' } },
        { name: 'sort', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'], default: 'desc' } },
      ],
      responses: {
        200: success('Appointments', ref('AppointmentList'), {
          example: {
            success: true,
            message: 'Appointments fetched successfully',
            data: { appointments: [exampleAppointment], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
          },
        }),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/appointments/my-appointments': {
    get: {
      tags: ['Appointments'],
      summary: 'My appointments (Patient: own; Doctor: assigned)',
      operationId: 'myAppointments',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        {
          name: 'period',
          in: 'query',
          description: 'upcoming = not yet ended (soonest first); past = ended (latest first); today',
          schema: { type: 'string', enum: ['upcoming', 'past', 'today'] },
        },
        statusParam,
        params.date('from_date', 'On or after'),
        params.date('to_date', 'On or before'),
      ],
      responses: {
        200: success('Appointments', ref('AppointmentList')),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/appointments/today': {
    get: {
      tags: ['Appointments'],
      summary: "Today's appointments (Admin, Receptionist, Nurse: all; Doctor: own)",
      operationId: 'todayAppointments',
      security: bearer,
      parameters: [
        statusParam,
        { name: 'doctor_id', in: 'query', description: 'Admin / Receptionist / Nurse only', schema: { type: 'integer' } },
      ],
      responses: {
        200: success('Today, by start time', {
          type: 'object',
          properties: {
            date: { type: 'string', format: 'date' },
            appointments: { type: 'array', items: ref('Appointment') },
            summary: {
              type: 'object',
              properties: {
                total: { type: 'integer' },
                by_status: { type: 'object', additionalProperties: { type: 'integer' }, example: { Booked: 3, Completed: 2 } },
              },
            },
          },
        }),
        ...authResponses,
      },
    },
  },
  '/appointments/queue': {
    get: {
      tags: ['Appointments'],
      summary: "Today's check-in queue of one doctor (Admin, Receptionist, Nurse, Doctor: own)",
      description:
        'Patients get a queue number when they are checked in (per doctor, per day). `waiting` lists the ' +
        'Checked In visits in queue order, so its first entry is the next patient to see.',
      operationId: 'appointmentQueue',
      security: bearer,
      parameters: [
        { name: 'doctor_id', in: 'query', description: 'Required for Admin / Receptionist / Nurse; ignored for a Doctor', schema: { type: 'integer' } },
      ],
      responses: {
        200: success('The queue', {
          type: 'object',
          properties: {
            date: { type: 'string', format: 'date' },
            doctor_id: { type: 'integer' },
            in_consultation: { type: 'array', items: ref('Appointment') },
            waiting: { type: 'array', items: ref('Appointment') },
          },
        }),
        ...authResponses,
      },
    },
  },
  '/appointments/calendar': {
    get: {
      tags: ['Appointments'],
      summary: 'Appointments grouped by date (all roles, scoped)',
      description: 'At most 62 days. Cancelled appointments are left out unless include_cancelled=true or a status is given.',
      operationId: 'appointmentCalendar',
      security: bearer,
      parameters: [
        params.date('from_date', 'First day', true),
        params.date('to_date', 'Last day', true),
        { name: 'doctor_id', in: 'query', description: 'Admin / Receptionist only', schema: { type: 'integer' } },
        statusParam,
        { name: 'include_cancelled', in: 'query', schema: { type: 'boolean', default: false } },
      ],
      responses: {
        200: success(
          'Calendar',
          {
            type: 'object',
            properties: {
              from_date: { type: 'string', format: 'date' },
              to_date: { type: 'string', format: 'date' },
              total: { type: 'integer' },
              calendar: {
                type: 'object',
                description: 'Keys are dates (YYYY-MM-DD); only days with appointments appear',
                additionalProperties: { type: 'array', items: ref('Appointment') },
              },
            },
          },
          {
            example: {
              success: true,
              message: 'Appointment calendar fetched successfully',
              data: { from_date: '2026-12-01', to_date: '2026-12-31', total: 1, calendar: { '2026-12-21': [exampleAppointment] } },
            },
          }
        ),
        400: responseRef('BadRequest'),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/appointments/{appointmentId}': {
    parameters: [appointmentIdParam],
    get: {
      tags: ['Appointments'],
      summary: 'Appointment details with history',
      description: 'Admin, Receptionist, Nurse, the assigned Doctor or the owning Patient. Others get 404.',
      operationId: 'getAppointment',
      security: bearer,
      responses: {
        200: success('Appointment', ref('AppointmentDetails')),
        ...authResponses,
        ...notFoundOrScope,
      },
    },
  },
  '/appointments/{appointmentId}/reschedule': {
    parameters: [appointmentIdParam],
    patch: {
      tags: ['Appointments'],
      summary: 'Reschedule (Admin, Receptionist, own Patient)',
      description:
        'Only Booked or Confirmed appointments. Patients must do it at least PATIENT_CHANGE_CUTOFF_HOURS before the start. ' +
        'The appointment keeps its ID; old and new times are recorded in reschedule_history, and the status returns to Booked.',
      operationId: 'rescheduleAppointment',
      security: bearer,
      requestBody: jsonBody('RescheduleRequest', {
        appointment_date: '2026-12-22',
        start_time: '10:00',
        end_time: '10:30',
        reason: 'Personal reason',
      }),
      responses: {
        200: success('Rescheduled', ref('AppointmentDetails')),
        400: errorResponse('Invalid new time, or inside the patient cut-off', {
          success: false,
          message: 'Appointments can only be rescheduled up to 2 hour(s) before they start. Please contact the clinic.',
          errors: [],
        }),
        ...authResponses,
        ...notFoundOrScope,
        409: slotTaken,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/appointments/{appointmentId}/cancel': {
    parameters: [appointmentIdParam],
    patch: {
      tags: ['Appointments'],
      summary: 'Cancel (Admin, Receptionist, own Patient)',
      description:
        'Patients: Booked or Confirmed only, at least PATIENT_CHANGE_CUTOFF_HOURS before the start. ' +
        'Staff may also cancel Checked In. Completed or already cancelled → 409. The slot is released immediately.',
      operationId: 'cancelAppointment',
      security: bearer,
      requestBody: jsonBody('CancelRequest', { cancellation_reason: 'Unable to attend' }),
      responses: {
        200: success('Cancelled', ref('AppointmentDetails')),
        400: responseRef('BadRequest'),
        ...authResponses,
        ...notFoundOrScope,
        409: errorResponse('Already cancelled or completed', {
          success: false,
          message: 'A completed appointment cannot be cancelled',
          errors: [],
        }),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/appointments/{appointmentId}/status': {
    parameters: [appointmentIdParam],
    patch: {
      tags: ['Appointments'],
      summary: 'Change status (Admin, Receptionist, assigned Doctor)',
      description:
        'Workflow: Booked → Confirmed → Checked In → In Consultation → Completed; Booked/Confirmed → Cancelled or No Show.\n\n' +
        '| Change | Allowed roles |\n|---|---|\n' +
        '| Booked → Confirmed | Admin, Receptionist, Doctor |\n' +
        '| Confirmed → Checked In | Admin, Receptionist |\n' +
        '| Checked In → In Consultation | Admin, Doctor |\n' +
        '| In Consultation → Completed | Admin, Doctor |\n' +
        '| Booked / Confirmed → Cancelled | Admin, Receptionist |\n' +
        '| Booked / Confirmed → No Show | Admin, Receptionist, Doctor |\n\n' +
        'Checked In, In Consultation and Completed only on or after the appointment date; No Show only after the start time. ' +
        'Admin may override any rule with `remarks`. Every change is written to status_history.',
      operationId: 'updateAppointmentStatus',
      security: bearer,
      requestBody: jsonBody('AppointmentStatusRequest', { status: 'Confirmed', remarks: 'Appointment confirmed' }),
      responses: {
        200: success('Status changed', ref('AppointmentDetails')),
        400: errorResponse('Invalid transition or too early', {
          success: false,
          message: 'Invalid status change from "Booked" to "Checked In". Allowed: Confirmed, Cancelled, No Show.',
          errors: [],
        }),
        ...authResponses,
        ...notFoundOrScope,
        409: errorResponse('Already in that status, or the slot was taken while cancelled', {
          success: false,
          message: 'The appointment is already "Confirmed"',
          errors: [],
        }),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/appointments/{appointmentId}/vitals': {
    parameters: [appointmentIdParam],
    put: {
      tags: ['Appointments'],
      summary: 'Record vitals before the consultation (Nurse, Admin)',
      description:
        'The nurse records the patient\'s vitals after check-in. Allowed only while the appointment is Checked In ' +
        'and has no consultation; an Admin may also correct them while it is In Consultation. One record per ' +
        'appointment: sending again updates the fields sent. When the doctor starts the consultation, these ' +
        'vitals become the consultation\'s vitals (pre-filled), and the doctor\'s changes update them.',
      operationId: 'recordAppointmentVitals',
      security: bearer,
      requestBody: jsonBody('AppointmentVitalsRequest', {
        blood_pressure: '120/80',
        pulse_rate: 72,
        temperature: 36.8,
        weight: 64,
        height: 168,
        pain_level: 4,
      }),
      responses: {
        200: success('Vitals recorded', ref('AppointmentVitals')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: errorResponse('Not Checked In, or the consultation has started', {
          success: false,
          message: 'Vitals can only be recorded after check-in and before the consultation starts',
          errors: [],
        }),
        422: responseRef('ValidationError'),
      },
    },
  },
};

module.exports = { schemas, paths };
