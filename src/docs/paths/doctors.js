'use strict';

const {
  ref,
  responseRef,
  bearer,
  success,
  jsonBody,
  errorResponse,
  fields,
  pagination,
  params,
  authResponses,
} = require('../helpers');

const exampleDoctor = {
  doctor_id: 5,
  full_name: 'Dr. Arjun Rao',
  specialization: 'Sports Physiotherapy',
  qualification: 'MPT (Sports)',
  experience_years: 8,
  consultation_fee: 800,
  profile_image: null,
};

const exampleDoctorRecord = {
  doctor_id: 5,
  user_id: 21,
  full_name: 'Dr. Arjun Rao',
  email: 'arjun.rao@example.com',
  phone: '+919900112233',
  profile_image: null,
  specialization: 'Sports Physiotherapy',
  qualification: 'MPT (Sports)',
  experience_years: 8,
  registration_number: 'IAP-L-12345',
  consultation_fee: 800,
  is_active: true,
  status: 'active',
  must_change_password: false,
  created_at: '2026-01-10T04:30:00.000Z',
  updated_at: '2026-12-15T04:30:00.000Z',
};

const doctorFieldDocs = {
  specialization: { type: 'string', minLength: 2, maxLength: 150 },
  qualification: { type: 'string', minLength: 2, maxLength: 200 },
  experience_years: { type: 'integer', minimum: 0, maximum: 70 },
  registration_number: { type: 'string', minLength: 3, maxLength: 100, description: 'Unique (case-insensitive)' },
  consultation_fee: { type: 'number', minimum: 0, maximum: 99999999.99, multipleOf: 0.01 },
};

const time = { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', example: '09:00' };

const schemas = {
  DoctorRecord: {
    type: 'object',
    description: 'Full doctor record, including contact details. Admin only.',
    properties: {
      doctor_id: { type: 'integer' },
      user_id: { type: 'integer' },
      full_name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      phone: { type: 'string' },
      profile_image: { type: 'string', nullable: true },
      ...doctorFieldDocs,
      is_active: { type: 'boolean' },
      status: { type: 'string', enum: ['active', 'inactive'] },
      must_change_password: { type: 'boolean', description: 'true until the temporary password is changed' },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    example: exampleDoctorRecord,
  },
  DoctorList: {
    type: 'object',
    properties: { doctors: { type: 'array', items: ref('DoctorRecord') }, pagination },
  },
  DoctorCreatedResult: {
    type: 'object',
    properties: {
      doctor: ref('DoctorRecord'),
      temporary_password: { type: 'string', description: 'Shown only once' },
      note: { type: 'string' },
    },
  },
  UpdateDoctorRequest: {
    type: 'object',
    minProperties: 1,
    description: 'Partial update. password and role fields are rejected.',
    properties: {
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      profile_image: { type: 'string', format: 'uri', maxLength: 1000, nullable: true },
      ...doctorFieldDocs,
    },
  },
  Doctor: {
    type: 'object',
    description: 'Public doctor details. Contact details are not exposed.',
    properties: {
      doctor_id: { type: 'integer' },
      full_name: { type: 'string' },
      specialization: { type: 'string' },
      qualification: { type: 'string' },
      experience_years: { type: 'integer' },
      consultation_fee: { type: 'number' },
      profile_image: { type: 'string', nullable: true },
    },
    example: exampleDoctor,
  },
  AvailabilityEntry: {
    type: 'object',
    required: ['day_of_week', 'start_time', 'end_time'],
    properties: {
      availability_id: { type: 'integer', readOnly: true },
      day_of_week: { type: 'integer', minimum: 0, maximum: 6, description: '0 = Sunday ... 6 = Saturday' },
      day_name: { type: 'string', readOnly: true, example: 'Monday' },
      start_time: time,
      end_time: { ...time, example: '13:00' },
      is_available: {
        type: 'boolean',
        default: true,
        description: 'false marks a blocked period (e.g. a break) inside a working window',
      },
    },
  },
  DoctorAvailability: {
    type: 'object',
    properties: {
      doctor_id: { type: 'integer' },
      doctor_name: { type: 'string' },
      availability: { type: 'array', items: ref('AvailabilityEntry') },
    },
  },
  ReplaceAvailabilityRequest: {
    type: 'object',
    required: ['availability'],
    description:
      'The complete weekly schedule; it replaces the existing one. Days without entries are days off. ' +
      'Windows of the same kind may not overlap on a day.',
    properties: { availability: { type: 'array', maxItems: 70, items: ref('AvailabilityEntry') } },
  },
  Slot: {
    type: 'object',
    properties: { start_time: time, end_time: { ...time, example: '09:30' } },
  },
  AvailableSlots: {
    type: 'object',
    properties: {
      doctor_id: { type: 'integer' },
      doctor_name: { type: 'string' },
      date: { type: 'string', format: 'date' },
      day_of_week: { type: 'integer' },
      slot_minutes: { type: 'integer', example: 30 },
      timezone: { type: 'string', example: 'Asia/Kolkata' },
      is_holiday: { type: 'boolean' },
      holiday_description: { type: 'string', nullable: true },
      available_slots: { type: 'array', items: ref('Slot'), description: 'Free future slots only' },
      slots: {
        type: 'array',
        description: 'Every slot inside working hours, with an availability flag (for a slot grid)',
        items: {
          allOf: [ref('Slot'), { type: 'object', properties: { available: { type: 'boolean' } } }],
        },
      },
    },
  },
  Holiday: {
    type: 'object',
    properties: {
      holiday_id: { type: 'integer' },
      holiday_date: { type: 'string', format: 'date' },
      description: { type: 'string', nullable: true },
      created_at: { type: 'string', format: 'date-time' },
    },
  },
  CreateHolidayRequest: {
    type: 'object',
    required: ['holiday_date'],
    properties: {
      holiday_date: { type: 'string', format: 'date', example: '2026-12-25' },
      description: { type: 'string', maxLength: 255, example: 'Christmas' },
    },
  },
};

const doctorIdParam = params.path('doctorId');
const duplicateDoctor = errorResponse('Email, phone or registration number already in use', {
  success: false,
  message: 'An account with these details already exists',
  errors: [{ field: 'registration_number', message: 'Registration number is already in use' }],
});

const paths = {
  '/doctors': {
    post: {
      tags: ['Doctors'],
      summary: 'Create a doctor account (Admin)',
      description:
        'Same as POST /admin/doctors, but returns the doctor record. The server generates a temporary ' +
        'password, returns it once and e-mails it; the doctor must change it at first login.',
      operationId: 'createDoctorRecord',
      security: bearer,
      requestBody: jsonBody('CreateDoctorRequest', {
        full_name: 'Dr. Arjun Rao',
        email: 'arjun.rao@example.com',
        phone: '+919900112233',
        specialization: 'Sports Physiotherapy',
        qualification: 'MPT (Sports)',
        experience_years: 8,
        registration_number: 'IAP-L-12345',
        consultation_fee: 800,
      }),
      responses: {
        201: success('Created', ref('DoctorCreatedResult')),
        ...authResponses,
        409: duplicateDoctor,
        422: responseRef('ValidationError'),
      },
    },
    get: {
      tags: ['Doctors'],
      summary: 'List active doctors (any role)',
      operationId: 'listDoctors',
      security: bearer,
      parameters: [
        { name: 'search', in: 'query', description: 'Name or specialization', schema: { type: 'string' } },
        { name: 'specialization', in: 'query', schema: { type: 'string' } },
      ],
      responses: {
        200: success(
          'Doctors',
          { type: 'object', properties: { doctors: { type: 'array', items: ref('Doctor') } } },
          { example: { success: true, message: 'Doctors fetched successfully', data: { doctors: [exampleDoctor] } } }
        ),
        ...authResponses,
      },
    },
  },
  '/doctors/manage': {
    get: {
      tags: ['Doctors'],
      summary: 'List doctors for management (Admin)',
      description: 'Paginated, includes inactive doctors and contact details. GET /doctors is the public list.',
      operationId: 'listDoctorsAdmin',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        {
          name: 'search',
          in: 'query',
          description: 'Name, email, phone, specialization or registration number',
          schema: { type: 'string' },
        },
        { name: 'is_active', in: 'query', schema: { type: 'boolean' } },
        { name: 'specialization', in: 'query', schema: { type: 'string' } },
        {
          name: 'sort',
          in: 'query',
          schema: { type: 'string', enum: ['newest', 'oldest', 'name'], default: 'newest' },
        },
      ],
      responses: {
        200: success('Doctors', ref('DoctorList')),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/doctors/{doctorId}': {
    parameters: [doctorIdParam],
    get: {
      tags: ['Doctors'],
      summary: 'Doctor details (any role)',
      description:
        'Admins get the full DoctorRecord, inactive doctors included. Other roles get the public Doctor ' +
        'profile, and 404 for an inactive doctor.',
      operationId: 'getDoctor',
      security: bearer,
      responses: {
        200: success('Doctor', { oneOf: [ref('DoctorRecord'), ref('Doctor')] }),
        ...authResponses,
        404: responseRef('NotFound'),
      },
    },
    put: {
      tags: ['Doctors'],
      summary: 'Update a doctor (Admin)',
      description: 'Partial update of account and professional details.',
      operationId: 'updateDoctor',
      security: bearer,
      requestBody: jsonBody('UpdateDoctorRequest', { consultation_fee: 900 }),
      responses: {
        200: success('Updated', ref('DoctorRecord')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: duplicateDoctor,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/doctors/{doctorId}/status': {
    parameters: [doctorIdParam],
    patch: {
      tags: ['Doctors'],
      summary: 'Activate or deactivate a doctor (Admin)',
      description:
        'Deactivating signs the doctor out of every session, blocks login and hides the doctor from booking. ' +
        'Existing appointments are not changed.',
      operationId: 'setDoctorStatus',
      security: bearer,
      requestBody: jsonBody('UpdateStatusRequest', { is_active: false }),
      responses: {
        200: success('Status changed', ref('DoctorRecord')),
        400: errorResponse('Tried to deactivate own account', {
          success: false,
          message: 'You cannot deactivate your own account',
          errors: [],
        }),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/doctors/{doctorId}/availability': {
    parameters: [doctorIdParam],
    get: {
      tags: ['Doctors'],
      summary: 'Weekly availability of a doctor (any role)',
      operationId: 'getDoctorAvailability',
      security: bearer,
      responses: {
        200: success('Weekly schedule', ref('DoctorAvailability')),
        ...authResponses,
        404: responseRef('NotFound'),
      },
    },
    put: {
      tags: ['Doctors'],
      summary: 'Replace the weekly availability (Admin, or the doctor themselves)',
      description:
        "Existing appointments are not changed. A doctor may only replace their own schedule; another doctor's ID returns 404.",
      operationId: 'replaceDoctorAvailability',
      security: bearer,
      requestBody: jsonBody('ReplaceAvailabilityRequest', {
        availability: [
          { day_of_week: 1, start_time: '09:00', end_time: '13:00' },
          { day_of_week: 1, start_time: '14:00', end_time: '18:00' },
          { day_of_week: 1, start_time: '11:00', end_time: '11:30', is_available: false },
          { day_of_week: 2, start_time: '09:00', end_time: '13:00' },
        ],
      }),
      responses: {
        200: success('Saved schedule', ref('DoctorAvailability')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/doctors/{doctorId}/available-slots': {
    parameters: [doctorIdParam],
    get: {
      tags: ['Doctors'],
      summary: 'Bookable slots for a date (any role)',
      description:
        'For display only: booking re-checks availability in a transaction. ' +
        'Excludes holidays, breaks, booked slots and (today) slots that have started.',
      operationId: 'getAvailableSlots',
      security: bearer,
      parameters: [params.date('date', 'Appointment date (today up to BOOKING_MAX_DAYS_AHEAD)', true)],
      responses: {
        200: success('Slots', ref('AvailableSlots'), {
          example: {
            success: true,
            message: 'Available slots fetched successfully',
            data: {
              doctor_id: 5,
              doctor_name: 'Dr. Arjun Rao',
              date: '2026-12-21',
              day_of_week: 1,
              slot_minutes: 30,
              timezone: 'Asia/Kolkata',
              is_holiday: false,
              available_slots: [
                { start_time: '09:00', end_time: '09:30' },
                { start_time: '09:30', end_time: '10:00' },
              ],
              slots: [
                { start_time: '09:00', end_time: '09:30', available: true },
                { start_time: '09:30', end_time: '10:00', available: true },
                { start_time: '10:00', end_time: '10:30', available: false },
              ],
            },
          },
        }),
        400: errorResponse('Date in the past or too far ahead', {
          success: false,
          message: 'The appointment date cannot be in the past',
          errors: [],
        }),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/clinic-holidays': {
    get: {
      tags: ['Clinic Holidays'],
      summary: 'List clinic holidays (any role)',
      description: 'Defaults to today through one year ahead.',
      operationId: 'listHolidays',
      security: bearer,
      parameters: [params.date('from_date', 'Start date'), params.date('to_date', 'End date')],
      responses: {
        200: success('Holidays', {
          type: 'object',
          properties: {
            from_date: { type: 'string', format: 'date' },
            to_date: { type: 'string', format: 'date' },
            holidays: { type: 'array', items: ref('Holiday') },
          },
        }),
        ...authResponses,
      },
    },
    post: {
      tags: ['Clinic Holidays'],
      summary: 'Add a clinic holiday (Admin)',
      description:
        'Appointments already booked on that day are not cancelled; `affected_appointments` tells you how many need attention.',
      operationId: 'createHoliday',
      security: bearer,
      requestBody: jsonBody('CreateHolidayRequest'),
      responses: {
        201: success('Holiday added', {
          type: 'object',
          properties: { holiday: ref('Holiday'), affected_appointments: { type: 'integer' } },
        }),
        ...authResponses,
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/clinic-holidays/{holidayId}': {
    parameters: [params.path('holidayId')],
    delete: {
      tags: ['Clinic Holidays'],
      summary: 'Remove a clinic holiday (Admin)',
      operationId: 'deleteHoliday',
      security: bearer,
      responses: {
        200: success('Holiday removed'),
        ...authResponses,
        404: responseRef('NotFound'),
      },
    },
  },
};

module.exports = { schemas, paths };
