'use strict';

/**
 * OpenAPI 3.0 description of the PhysioClinic API, served by Swagger UI at /api-docs.
 *
 * Keep this file in step with src/routes/*.routes.js and src/validators/*.js.
 * Role names and the password rule are imported so they cannot drift.
 */

const { version } = require('../../package.json');
const {
  GENDERS,
  BLOOD_GROUPS,
  ref,
  responseRef,
  bearer,
  success,
  jsonBody,
  errorResponse,
  fields,
  authResponses,
} = require('./helpers');
const patientDocs = require('./paths/patients');
const doctorDocs = require('./paths/doctors');
const appointmentDocs = require('./paths/appointments');
const consultationDocs = require('./paths/consultations');
const prescriptionDocs = require('./paths/prescriptions');
const medicineDocs = require('./paths/medicines');
const receptionistDocs = require('./paths/receptionists');
const nurseDocs = require('./paths/nurses');
const assetDocs = require('./paths/assets');
const expenseDocs = require('./paths/expenses');
const patientChartDocs = require('./paths/patient-chart');
const billingDocs = require('./paths/billing');
const adminOpsDocs = require('./paths/admin-ops');

// ---------------------------------------------------------------------------
// Examples
// ---------------------------------------------------------------------------

const exampleUser = {
  user_id: 12,
  full_name: 'Jane Doe',
  email: 'jane.doe@example.com',
  phone: '+919876543210',
  profile_image: null,
  is_active: true,
  must_change_password: false,
  created_at: '2026-12-14T09:30:00.000Z',
  updated_at: '2026-12-14T09:30:00.000Z',
  roles: ['Patient'],
};

const examplePatientProfile = {
  patient_id: 7,
  patient_code: 'PT-2026-000007',
  date_of_birth: '1990-05-21',
  gender: 'Female',
  blood_group: 'O+',
  address: '12 MG Road, Bengaluru',
  emergency_contact_name: 'John Doe',
  emergency_contact_phone: '+919812345678',
  created_at: '2026-12-14T09:30:00.000Z',
};

const exampleDoctorProfile = {
  doctor_id: 3,
  specialization: 'Sports Physiotherapy',
  qualification: 'MPT (Sports)',
  experience_years: 8,
  registration_number: 'IAP-L-12345',
  consultation_fee: 800,
  created_at: '2026-12-14T09:30:00.000Z',
};

const exampleTokens = {
  access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  refresh_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  token_type: 'Bearer',
  expires_in: 900,
  refresh_expires_in: 604800,
};

const exampleAuthPayload = {
  user: {
    user_id: 12,
    full_name: 'Jane Doe',
    email: 'jane.doe@example.com',
    phone: '+919876543210',
    profile_image: null,
    roles: ['Patient'],
    active_role: 'Patient',
    must_change_password: false,
  },
  ...exampleTokens,
};

const TEMP_PASSWORD_NOTE =
  'Share this temporary password securely. It is shown only once and must be changed at first login.';

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

const schemas = {
  // Envelopes ---------------------------------------------------------------
  FieldError: {
    type: 'object',
    required: ['message'],
    properties: {
      field: { type: 'string', example: 'email' },
      message: { type: 'string', example: 'email must be a valid email' },
      location: { type: 'string', enum: ['body', 'query', 'params'], description: 'Present on validation errors' },
    },
  },
  ErrorEnvelope: {
    type: 'object',
    required: ['success', 'message', 'errors'],
    properties: {
      success: { type: 'boolean', example: false },
      message: { type: 'string' },
      errors: { type: 'array', items: ref('FieldError') },
      stack: { type: 'string', description: 'Development only, on 5xx errors' },
    },
  },
  PaginationMeta: {
    type: 'object',
    required: ['page', 'limit', 'total', 'total_pages'],
    properties: {
      page: { type: 'integer', example: 1 },
      limit: { type: 'integer', example: 20 },
      total: { type: 'integer', example: 42 },
      total_pages: { type: 'integer', example: 3 },
    },
  },

  // Entities ----------------------------------------------------------------
  User: {
    type: 'object',
    properties: {
      user_id: { type: 'integer' },
      full_name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      phone: { type: 'string' },
      profile_image: { type: 'string', format: 'uri', nullable: true },
      is_active: { type: 'boolean' },
      must_change_password: { type: 'boolean' },
      created_at: fields.timestamp,
      updated_at: fields.timestamp,
      roles: { type: 'array', items: fields.role },
    },
    example: exampleUser,
  },
  PatientProfile: {
    type: 'object',
    properties: {
      patient_id: { type: 'integer' },
      patient_code: { type: 'string' },
      date_of_birth: { type: 'string', format: 'date' },
      gender: { type: 'string', enum: GENDERS },
      blood_group: { type: 'string', enum: BLOOD_GROUPS },
      address: { type: 'string' },
      emergency_contact_name: { type: 'string' },
      emergency_contact_phone: { type: 'string' },
      created_at: fields.timestamp,
    },
    example: examplePatientProfile,
  },
  DoctorProfile: {
    type: 'object',
    properties: {
      doctor_id: { type: 'integer' },
      specialization: { type: 'string' },
      qualification: { type: 'string' },
      experience_years: { type: 'integer' },
      registration_number: { type: 'string' },
      consultation_fee: { type: 'number' },
      created_at: fields.timestamp,
    },
    example: exampleDoctorProfile,
  },
  Profiles: {
    type: 'object',
    description: 'Only the keys for roles the user holds are present.',
    properties: {
      doctor: { allOf: [ref('DoctorProfile')], nullable: true },
      patient: { allOf: [ref('PatientProfile')], nullable: true },
      receptionist: { allOf: [ref('ReceptionistProfile')], nullable: true },
      nurse: { allOf: [ref('NurseProfile')], nullable: true },
    },
  },
  UserWithProfiles: {
    allOf: [ref('User'), { type: 'object', properties: { profiles: ref('Profiles') } }],
  },
  CurrentUser: {
    allOf: [
      ref('UserWithProfiles'),
      {
        type: 'object',
        properties: {
          active_role: fields.role,
          account_status: { type: 'string', enum: ['active', 'inactive'] },
        },
      },
    ],
  },
  AuthUser: {
    type: 'object',
    properties: {
      user_id: { type: 'integer' },
      full_name: { type: 'string' },
      email: { type: 'string', format: 'email' },
      phone: { type: 'string' },
      profile_image: { type: 'string', format: 'uri', nullable: true },
      roles: { type: 'array', items: fields.role },
      active_role: fields.role,
      must_change_password: {
        type: 'boolean',
        description: 'True for staff accounts still using their temporary password.',
      },
      patient_id: { type: 'integer', nullable: true, description: 'patient_profiles.patient_id, null if the user has no patient profile' },
      doctor_id: { type: 'integer', nullable: true, description: 'doctor_profiles.doctor_id, null if the user has no doctor profile' },
      receptionist_id: {
        type: 'integer',
        nullable: true,
        description: 'receptionist_profiles.receptionist_id, null if the user has no receptionist profile',
      },
      nurse_id: {
        type: 'integer',
        nullable: true,
        description: 'nurse_profiles.nurse_id, null if the user has no nurse profile',
      },
    },
  },
  Tokens: {
    type: 'object',
    properties: {
      access_token: {
        type: 'string',
        description:
          'JWT (HS256). Claims: user_id, email, full_name, phone, profile_image, is_active, ' +
          'must_change_password, roles, active_role, token_type, iat, exp, iss, aud, sub. ' +
          'Never contains passwords or medical/profile data.',
      },
      refresh_token: { type: 'string' },
      token_type: { type: 'string', example: 'Bearer' },
      expires_in: { type: 'integer', description: 'Access token lifetime in seconds' },
      refresh_expires_in: { type: 'integer', description: 'Refresh token lifetime in seconds' },
    },
  },
  AuthPayload: {
    allOf: [{ type: 'object', properties: { user: ref('AuthUser') } }, ref('Tokens')],
  },

  // Auth requests -----------------------------------------------------------
  RegisterRequest: {
    type: 'object',
    additionalProperties: false,
    required: [
      'full_name',
      'email',
      'phone',
      'password',
      'confirm_password',
      'date_of_birth',
      'gender',
      'blood_group',
      'address',
      'emergency_contact_name',
      'emergency_contact_phone',
    ],
    description: 'Role fields (role, roles, role_id, role_ids, role_name, is_active) are rejected.',
    properties: {
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      password: fields.password,
      confirm_password: { type: 'string', format: 'password', description: 'Must equal password' },
      date_of_birth: { type: 'string', format: 'date', description: 'ISO date, 1900-01-01 to today' },
      gender: { type: 'string', enum: GENDERS, description: 'Case-insensitive' },
      blood_group: { type: 'string', enum: BLOOD_GROUPS },
      address: { type: 'string', minLength: 5, maxLength: 500 },
      emergency_contact_name: fields.fullName,
      emergency_contact_phone: fields.phone,
    },
  },
  LoginRequest: {
    type: 'object',
    required: ['email', 'password'],
    properties: {
      email: fields.email,
      password: { type: 'string', format: 'password', minLength: 1, maxLength: 128 },
      active_role: {
        ...fields.role,
        description: 'Role to act as when the user holds several. Defaults to the highest-priority role.',
      },
    },
  },
  RefreshTokenRequest: {
    type: 'object',
    required: ['refresh_token'],
    properties: { refresh_token: fields.refreshToken },
  },
  LogoutRequest: {
    type: 'object',
    description: 'refresh_token is required unless all_devices is true.',
    properties: {
      refresh_token: fields.refreshToken,
      all_devices: { type: 'boolean', default: false, description: 'Revoke every session of this user' },
    },
  },
  ChangePasswordRequest: {
    type: 'object',
    required: ['current_password', 'new_password', 'confirm_password'],
    properties: {
      current_password: { type: 'string', format: 'password', minLength: 1, maxLength: 128 },
      new_password: fields.password,
      confirm_password: { type: 'string', format: 'password', description: 'Must equal new_password' },
    },
  },
  ForgotPasswordRequest: {
    type: 'object',
    required: ['email'],
    properties: { email: fields.email },
  },
  VerifyOtpRequest: {
    type: 'object',
    required: ['email', 'otp'],
    properties: { email: fields.email, otp: fields.otp },
  },
  ResetPasswordWithToken: {
    type: 'object',
    title: 'With reset_token',
    required: ['reset_token', 'new_password', 'confirm_password'],
    properties: {
      reset_token: { type: 'string', maxLength: 256, description: 'From POST /auth/verify-otp' },
      new_password: fields.password,
      confirm_password: { type: 'string', format: 'password' },
    },
  },
  ResetPasswordWithOtp: {
    type: 'object',
    title: 'With email and otp',
    required: ['email', 'otp', 'new_password', 'confirm_password'],
    properties: {
      email: fields.email,
      otp: fields.otp,
      new_password: fields.password,
      confirm_password: { type: 'string', format: 'password' },
    },
  },
  ResetPasswordRequest: {
    oneOf: [ref('ResetPasswordWithToken'), ref('ResetPasswordWithOtp')],
  },
  UpdateMeRequest: {
    type: 'object',
    minProperties: 1,
    description:
      'Partial update of your own account. Doctor fields need the Doctor active role (422 otherwise). ' +
      'email, password, roles, active_role, is_active, profile_image and consultation_fee are rejected (422): ' +
      'email changes stay with the Admin and the photo goes through POST /auth/me/photo.',
    properties: {
      full_name: fields.fullName,
      phone: fields.phone,
      specialization: { type: 'string', minLength: 2, maxLength: 150, description: 'Doctor only' },
      qualification: { type: 'string', minLength: 2, maxLength: 200, description: 'Doctor only' },
      experience_years: { type: 'integer', minimum: 0, maximum: 70, description: 'Doctor only' },
      registration_number: { type: 'string', minLength: 3, maxLength: 100, description: 'Doctor only; unique' },
    },
  },
  PhotoUploadRequest: {
    type: 'object',
    required: ['file'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: 'JPEG, PNG or WebP, at most 4 MB. The type is checked from the file contents.',
      },
    },
  },
  ProfileImage: {
    type: 'object',
    properties: { profile_image: { type: 'string', format: 'uri', nullable: true } },
  },
  VerifyOtpResult: {
    type: 'object',
    properties: {
      reset_token: { type: 'string' },
      expires_in: { type: 'integer', description: 'Seconds until the reset token expires' },
    },
  },

  // Admin requests ----------------------------------------------------------
  StaffAccountRequest: {
    type: 'object',
    required: ['full_name', 'email', 'phone'],
    description:
      'The server generates the password. password and role fields are rejected.',
    properties: {
      full_name: fields.fullName,
      email: fields.email,
      phone: fields.phone,
      profile_image: { type: 'string', format: 'uri', maxLength: 1000, description: 'http(s) URL' },
    },
  },
  CreateReceptionistRequest: {
    allOf: [
      ref('StaffAccountRequest'),
      {
        type: 'object',
        properties: {
          shift: { type: 'string', maxLength: 100, nullable: true, example: 'Morning (8 AM – 2 PM)' },
          joined_on: {
            type: 'string',
            format: 'date',
            description: "Not in the future. Defaults to today's clinic date.",
          },
        },
      },
    ],
  },
  CreateDoctorRequest: {
    allOf: [
      ref('StaffAccountRequest'),
      {
        type: 'object',
        required: ['specialization', 'qualification', 'experience_years', 'registration_number', 'consultation_fee'],
        properties: {
          specialization: { type: 'string', minLength: 2, maxLength: 150 },
          qualification: { type: 'string', minLength: 2, maxLength: 200 },
          experience_years: { type: 'integer', minimum: 0, maximum: 70 },
          registration_number: { type: 'string', minLength: 3, maxLength: 100 },
          consultation_fee: { type: 'number', minimum: 0, maximum: 99999999.99, multipleOf: 0.01 },
        },
      },
    ],
  },
  UpdateStatusRequest: {
    type: 'object',
    required: ['is_active'],
    properties: {
      is_active: {
        type: 'boolean',
        description: 'Must be a JSON boolean. false also revokes all of the user\'s sessions.',
      },
    },
  },
  StaffCreated: {
    type: 'object',
    properties: {
      user: ref('User'),
      temporary_password: { type: 'string', description: 'Shown only once' },
      note: { type: 'string', example: TEMP_PASSWORD_NOTE },
    },
  },
  DoctorCreated: {
    allOf: [ref('StaffCreated'), { type: 'object', properties: { doctor_profile: ref('DoctorProfile') } }],
  },
  ReceptionistCreated: {
    allOf: [
      ref('StaffCreated'),
      { type: 'object', properties: { receptionist_profile: ref('ReceptionistProfile') } },
    ],
  },
};

const responses = {
  BadRequest: errorResponse('Bad request', {
    success: false,
    message: 'Malformed JSON in request body',
    errors: [],
  }),
  Unauthorized: errorResponse('Missing, invalid or expired access token', {
    success: false,
    message: 'Access token expired',
    errors: [],
  }),
  Forbidden: errorResponse('Account deactivated or role not permitted', {
    success: false,
    message: 'You do not have permission to perform this action',
    errors: [],
  }),
  NotFound: errorResponse('Resource not found', { success: false, message: 'User not found', errors: [] }),
  Conflict: errorResponse('Duplicate email, phone or registration number', {
    success: false,
    message: 'An account with these details already exists',
    errors: [{ field: 'email', message: 'Email is already registered' }],
  }),
  ValidationError: errorResponse('Request failed validation', {
    success: false,
    message: 'Validation failed',
    errors: [{ field: 'email', message: 'email must be a valid email', location: 'body' }],
  }),
  TooManyRequests: errorResponse('Rate limit exceeded', {
    success: false,
    message: 'Too many requests. Please try again later.',
    errors: [],
  }),
};

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const paths = {
  '/health': {
    servers: [{ url: '/' }],
    get: {
      tags: ['System'],
      summary: 'Health check (server and database)',
      operationId: 'health',
      responses: {
        200: success('Server and database are up', {
          type: 'object',
          properties: { status: { type: 'string' }, database: { type: 'string' } },
        }, { example: { success: true, message: 'OK', data: { status: 'up', database: 'up' } } }),
        503: errorResponse('Database unavailable', { success: false, message: 'Database unavailable', errors: [] }),
      },
    },
  },

  // Auth --------------------------------------------------------------------
  '/auth/register': {
    post: {
      tags: ['Auth'],
      summary: 'Patient self-registration',
      description: 'Always creates a Patient account. Limited to 5 requests per hour per IP.',
      operationId: 'register',
      requestBody: jsonBody('RegisterRequest', {
        full_name: 'Jane Doe',
        email: 'jane.doe@example.com',
        phone: '+919876543210',
        password: 'Str0ng@Pass',
        confirm_password: 'Str0ng@Pass',
        date_of_birth: '1990-05-21',
        gender: 'Female',
        blood_group: 'O+',
        address: '12 MG Road, Bengaluru',
        emergency_contact_name: 'John Doe',
        emergency_contact_phone: '+919812345678',
      }),
      responses: {
        201: success(
          'Patient registered',
          {
            type: 'object',
            properties: { user: ref('User'), patient_profile: ref('PatientProfile') },
          },
          {
            example: {
              success: true,
              message: 'Registration successful. Please log in to continue.',
              data: { user: exampleUser, patient_profile: examplePatientProfile },
            },
          }
        ),
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
        429: responseRef('TooManyRequests'),
      },
    },
  },
  '/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Log in (all roles)',
      description:
        'Returns an access token and a refresh token. The access token carries the user\'s account details ' +
        '(name, email, phone, profile image, status, roles, active role) as claims. ' +
        'Copy access_token into **Authorize** to call protected endpoints.',
      operationId: 'login',
      requestBody: jsonBody('LoginRequest', { email: 'jane.doe@example.com', password: 'Str0ng@Pass' }),
      responses: {
        200: success('Logged in', ref('AuthPayload'), {
          example: { success: true, message: 'Login successful', data: exampleAuthPayload },
        }),
        401: errorResponse('Invalid credentials', { success: false, message: 'Invalid email or password', errors: [] }),
        403: responseRef('Forbidden'),
        422: responseRef('ValidationError'),
        429: responseRef('TooManyRequests'),
      },
    },
  },
  '/auth/refresh-token': {
    post: {
      tags: ['Auth'],
      summary: 'Rotate tokens',
      description: 'Exchanges a refresh token for a new token pair. The old refresh token is revoked.',
      operationId: 'refreshToken',
      requestBody: jsonBody('RefreshTokenRequest'),
      responses: {
        200: success('New token pair', ref('AuthPayload'), {
          example: { success: true, message: 'Token refreshed successfully', data: exampleAuthPayload },
        }),
        ...authResponses,
        422: responseRef('ValidationError'),
        429: responseRef('TooManyRequests'),
      },
    },
  },
  '/auth/forgot-password': {
    post: {
      tags: ['Auth'],
      summary: 'Send a password reset OTP',
      description: 'Always returns the same generic message, whether or not the email is registered.',
      operationId: 'forgotPassword',
      requestBody: jsonBody('ForgotPasswordRequest', { email: 'jane.doe@example.com' }),
      responses: {
        200: success('Generic acknowledgement', null, {
          example: {
            success: true,
            message: 'If an account exists for this email, a password reset code has been sent.',
            data: {},
          },
        }),
        422: responseRef('ValidationError'),
        429: responseRef('TooManyRequests'),
      },
    },
  },
  '/auth/verify-otp': {
    post: {
      tags: ['Auth'],
      summary: 'Exchange the OTP for a reset token',
      operationId: 'verifyOtp',
      requestBody: jsonBody('VerifyOtpRequest', { email: 'jane.doe@example.com', otp: '482913' }),
      responses: {
        200: success('OTP verified', ref('VerifyOtpResult'), {
          example: {
            success: true,
            message: 'OTP verified successfully',
            data: { reset_token: '9f2c...e1', expires_in: 900 },
          },
        }),
        400: errorResponse('Invalid, expired or over-attempted OTP', {
          success: false,
          message: 'Invalid or expired OTP',
          errors: [],
        }),
        422: responseRef('ValidationError'),
        429: responseRef('TooManyRequests'),
      },
    },
  },
  '/auth/reset-password': {
    post: {
      tags: ['Auth'],
      summary: 'Reset the password',
      description: 'Send either `reset_token` (from verify-otp), or `email` and `otp`. All sessions are revoked.',
      operationId: 'resetPassword',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: ref('ResetPasswordRequest'),
            examples: {
              withToken: {
                summary: 'With reset_token',
                value: { reset_token: '9f2c...e1', new_password: 'N3w@Passw0rd', confirm_password: 'N3w@Passw0rd' },
              },
              withOtp: {
                summary: 'With email and otp',
                value: {
                  email: 'jane.doe@example.com',
                  otp: '482913',
                  new_password: 'N3w@Passw0rd',
                  confirm_password: 'N3w@Passw0rd',
                },
              },
            },
          },
        },
      },
      responses: {
        200: success('Password reset', null, {
          example: {
            success: true,
            message: 'Password has been reset successfully. Please log in with your new password.',
            data: {},
          },
        }),
        400: errorResponse('Invalid OTP or reset token', {
          success: false,
          message: 'Invalid or expired reset token',
          errors: [],
        }),
        422: responseRef('ValidationError'),
        429: responseRef('TooManyRequests'),
      },
    },
  },
  '/auth/logout': {
    post: {
      tags: ['Auth'],
      summary: 'Log out',
      description: 'Revokes the given refresh token, or every session when all_devices is true.',
      operationId: 'logout',
      security: bearer,
      requestBody: jsonBody('LogoutRequest', { refresh_token: exampleTokens.refresh_token }),
      responses: {
        200: success('Logged out', null, { example: { success: true, message: 'Logout successful', data: {} } }),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/auth/me': {
    get: {
      tags: ['Auth'],
      summary: 'Current user',
      description: 'Returns the user with roles, active role, account status and role profiles.',
      operationId: 'me',
      security: bearer,
      responses: {
        200: success('Current user', ref('CurrentUser'), {
          example: {
            success: true,
            message: 'User fetched successfully',
            data: {
              ...exampleUser,
              active_role: 'Patient',
              account_status: 'active',
              profiles: { patient: examplePatientProfile },
            },
          },
        }),
        ...authResponses,
        404: responseRef('NotFound'),
      },
    },
    put: {
      tags: ['Auth'],
      summary: 'Update my profile (any role)',
      description:
        'Name and phone for every user; with the Doctor active role also specialization, qualification, ' +
        'experience_years and registration_number. Returns the same payload as GET /auth/me. Tokens are not reissued.',
      operationId: 'updateMe',
      security: bearer,
      requestBody: jsonBody('UpdateMeRequest', { full_name: 'Dr. Kavya Raman', qualification: 'MPT (Ortho)' }),
      responses: {
        200: success('Updated current user', ref('CurrentUser')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: errorResponse('Phone or registration number already used', {
          success: false,
          message: 'An account with these details already exists',
          errors: [{ field: 'registration_number', message: 'Registration number is already in use' }],
        }),
        422: errorResponse('Invalid or forbidden field', {
          success: false,
          message: 'Validation failed',
          errors: [{ field: 'qualification', message: 'Only doctors can set this field', location: 'body' }],
        }),
      },
    },
  },
  '/auth/me/photo': {
    post: {
      tags: ['Auth'],
      summary: 'Upload my profile photo (any role)',
      description:
        'Stored in Vercel Blob as a public image; users.profile_image is set to its URL. ' +
        'The previous photo is deleted afterwards if it was stored by this server.',
      operationId: 'uploadMyPhoto',
      security: bearer,
      requestBody: { required: true, content: { 'multipart/form-data': { schema: ref('PhotoUploadRequest') } } },
      responses: {
        200: success('New photo URL', ref('ProfileImage'), {
          example: {
            success: true,
            message: 'Profile photo updated successfully',
            data: { profile_image: 'https://abc123.public.blob.vercel-storage.com/users/12/avatar-Xy12.jpg' },
          },
        }),
        400: responseRef('BadRequest'),
        ...authResponses,
        413: patientChartDocs.tooLarge,
        422: errorResponse('Missing file or unsupported type', {
          success: false,
          message: 'Unsupported file type',
          errors: [{ field: 'file', message: 'Only JPEG, PNG and WebP images are accepted', location: 'body' }],
        }),
        503: patientChartDocs.storageUnavailable,
      },
    },
    delete: {
      tags: ['Auth'],
      summary: 'Remove my profile photo (any role)',
      operationId: 'deleteMyPhoto',
      security: bearer,
      responses: {
        200: success('Photo removed', ref('ProfileImage'), {
          example: { success: true, message: 'Profile photo removed successfully', data: { profile_image: null } },
        }),
        ...authResponses,
        503: patientChartDocs.storageUnavailable,
      },
    },
  },
  '/auth/change-password': {
    post: {
      tags: ['Auth'],
      summary: 'Change password',
      description: 'Revokes every session. The client must log in again.',
      operationId: 'changePassword',
      security: bearer,
      requestBody: jsonBody('ChangePasswordRequest', {
        current_password: 'Str0ng@Pass',
        new_password: 'N3w@Passw0rd',
        confirm_password: 'N3w@Passw0rd',
      }),
      responses: {
        200: success('Password changed', null, {
          example: {
            success: true,
            message: 'Password changed successfully. Please log in again on all devices.',
            data: {},
          },
        }),
        400: errorResponse('Current password is incorrect', {
          success: false,
          message: 'Current password is incorrect',
          errors: [],
        }),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },

  // Admin -------------------------------------------------------------------
  '/admin/doctors': {
    post: {
      tags: ['Admin'],
      summary: 'Create a doctor account',
      description: 'Creates the user, the Doctor role and the doctor profile. Returns a one-time temporary password.',
      operationId: 'createDoctor',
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
        201: success('Doctor created', ref('DoctorCreated'), {
          example: {
            success: true,
            message: 'Doctor account created successfully',
            data: {
              user: {
                ...exampleUser,
                full_name: 'Dr. Arjun Rao',
                email: 'arjun.rao@example.com',
                must_change_password: true,
                roles: ['Doctor'],
              },
              doctor_profile: exampleDoctorProfile,
              temporary_password: 'Xk7@pQ2mLr9#',
              note: TEMP_PASSWORD_NOTE,
            },
          },
        }),
        ...authResponses,
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/admin/receptionists': {
    post: {
      tags: ['Admin'],
      summary: 'Create a receptionist account',
      operationId: 'createReceptionist',
      security: bearer,
      requestBody: jsonBody('CreateReceptionistRequest', {
        full_name: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+919811223344',
        shift: 'Morning (8 AM – 2 PM)',
      }),
      responses: {
        201: success('Receptionist created', ref('ReceptionistCreated'), {
          example: {
            success: true,
            message: 'Receptionist account created successfully',
            data: {
              user: {
                ...exampleUser,
                full_name: 'Priya Nair',
                email: 'priya.nair@example.com',
                must_change_password: true,
                roles: ['Receptionist'],
              },
              receptionist_profile: {
                receptionist_id: 3,
                shift: 'Morning (8 AM – 2 PM)',
                joined_on: '2026-12-15',
                created_at: '2026-12-15T04:30:00.000Z',
                updated_at: '2026-12-15T04:30:00.000Z',
              },
              temporary_password: 'Xk7@pQ2mLr9#',
              note: TEMP_PASSWORD_NOTE,
            },
          },
        }),
        ...authResponses,
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/admin/nurses': {
    post: {
      tags: ['Admin'],
      summary: 'Create a nurse account',
      description:
        'The server generates a temporary password, returns it once and e-mails it; the nurse must change it at ' +
        'first login. Same as POST /nurses.',
      operationId: 'createNurse',
      security: bearer,
      requestBody: jsonBody('CreateNurseRequest', {
        full_name: 'Priya N',
        email: 'nurse@physio.com',
        phone: '+919900077889',
        shift: 'Morning (8 AM – 2 PM)',
      }),
      responses: {
        201: success('Nurse created', ref('NurseCreatedResult')),
        ...authResponses,
        409: responseRef('Conflict'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/admin/users': {
    get: {
      tags: ['Admin'],
      summary: 'List users',
      operationId: 'listUsers',
      security: bearer,
      parameters: [
        { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
        { name: 'role', in: 'query', schema: fields.role },
        { name: 'is_active', in: 'query', schema: { type: 'boolean' } },
        {
          name: 'search',
          in: 'query',
          description: 'Matches name, email or phone (case-insensitive)',
          schema: { type: 'string', maxLength: 100 },
        },
      ],
      responses: {
        200: success(
          'Paged users',
          { type: 'object', properties: { users: { type: 'array', items: ref('User') } } },
          {
            withMeta: true,
            example: {
              success: true,
              message: 'Users fetched successfully',
              data: { users: [exampleUser] },
              meta: { page: 1, limit: 20, total: 1, total_pages: 1 },
            },
          }
        ),
        ...authResponses,
        422: responseRef('ValidationError'),
      },
    },
  },
  '/admin/users/{userId}': {
    parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
    get: {
      tags: ['Admin'],
      summary: 'User details with roles and profiles',
      operationId: 'getUser',
      security: bearer,
      responses: {
        200: success('User', ref('UserWithProfiles'), {
          example: {
            success: true,
            message: 'User fetched successfully',
            data: { ...exampleUser, profiles: { patient: examplePatientProfile } },
          },
        }),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
  },
  '/admin/users/{userId}/status': {
    parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
    patch: {
      tags: ['Admin'],
      summary: 'Activate or deactivate a user',
      description: 'Deactivating revokes all of the user\'s sessions. Admins cannot deactivate themselves.',
      operationId: 'updateUserStatus',
      security: bearer,
      requestBody: jsonBody('UpdateStatusRequest', { is_active: false }),
      responses: {
        200: success('Status updated', ref('User'), {
          example: {
            success: true,
            message: 'User deactivated successfully',
            data: { ...exampleUser, is_active: false },
          },
        }),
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
};

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'PhysioClinic API',
    version,
    description:
      'Authentication, patients, doctor schedules and appointments for the Physiotherapy Clinic Management System.\n\n' +
      'Every response uses the envelope `{ success, message, data }` or `{ success: false, message, errors }`.\n\n' +
      '**To call protected endpoints:** run `POST /auth/login`, copy `data.access_token`, ' +
      'click **Authorize** and paste the token (without the `Bearer ` prefix).\n\n' +
      'Patient, doctor, appointment, consultation and prescription endpoints authorise by the **active role** chosen at login ' +
      '(`active_role`), and scope records to it: patients see only their own data, doctors only their own appointments. ' +
      'Records outside your scope return 404. Dates are `YYYY-MM-DD` and times `HH:MM` in the clinic timezone.',
  },
  servers: [{ url: '/api/v1', description: 'This server' }],
  tags: [
    { name: 'Auth', description: 'Registration, login, tokens and passwords' },
    { name: 'Admin', description: 'Staff accounts and user management (Admin role only)' },
    { name: 'Patients', description: 'Patient registration, profiles and appointment history' },
    {
      name: 'Patient chart',
      description:
        'Assessment, re-evaluations, follow-ups, notes, medical documents, allergies and medical history ' +
        '(Admin, treating Doctor; Patient read-only; no Receptionist access)',
    },
    {
      name: 'Doctors',
      description: 'Doctor list and details, account management (Admin), weekly availability and bookable slots',
    },
    { name: 'Clinic Holidays', description: 'Days the clinic is closed (no bookings)' },
    { name: 'Appointments', description: 'Booking, listing, rescheduling, cancellation and status workflow' },
    { name: 'Consultations', description: 'Clinical record of an appointment, with vitals and revision history' },
    { name: 'Prescriptions', description: 'Medicines prescribed in a consultation, with revision history' },
    { name: 'Medicines', description: 'Medicine catalogue used for prescribing' },
    { name: 'Receptionists', description: 'Receptionist accounts and work details (Admin role only)' },
    { name: 'Nurses', description: 'Nurse accounts and work details (Admin role only)' },
    { name: 'Assets', description: 'Clinic equipment, maintenance schedule and repair log (Admin role only)' },
    { name: 'Expenses', description: 'Clinic spending, including expenses created from repairs (Admin role only)' },
    { name: 'Billing', description: 'Payment requests (dues), payments and bills, refunds, cash closing, print settings and income reports' },
    { name: 'Admin operations', description: 'Admin dashboard, access logs, patient overview, employees and print jobs (Admin role only)' },
    { name: 'Treatment plans', description: 'Courses of physiotherapy sessions, exercises and session log' },
    { name: 'System', description: 'Operational endpoints' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      ...schemas,
      ...patientDocs.schemas,
      ...doctorDocs.schemas,
      ...appointmentDocs.schemas,
      ...consultationDocs.schemas,
      ...prescriptionDocs.schemas,
      ...medicineDocs.schemas,
      ...receptionistDocs.schemas,
      ...nurseDocs.schemas,
      ...assetDocs.schemas,
      ...expenseDocs.schemas,
      ...patientChartDocs.schemas,
      ...billingDocs.schemas,
      ...adminOpsDocs.schemas,
    },
    responses,
  },
  paths: {
    ...paths,
    ...patientDocs.paths,
    ...doctorDocs.paths,
    ...appointmentDocs.paths,
    ...consultationDocs.paths,
    ...prescriptionDocs.paths,
    ...medicineDocs.paths,
    ...receptionistDocs.paths,
    ...nurseDocs.paths,
    ...assetDocs.paths,
    ...expenseDocs.paths,
    ...patientChartDocs.paths,
    ...billingDocs.paths,
    ...adminOpsDocs.paths,
  },
};
