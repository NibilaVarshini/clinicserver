# PhysioClinic API

This is the Express.js and PostgreSQL backend for the Physiotherapy Clinic Management System. It provides:

- patient self-registration
- a common login for all roles
- JWT access tokens and rotating refresh tokens
- logout, current user and change password
- forgot/reset password with OTP
- admin-only creation of doctor and receptionist accounts, and user management
- receptionist management for admins: list, search, edit shift and joining date, activate or deactivate
- patient management: staff registration, search, profiles and appointment history
- doctor weekly availability, clinic holidays and bookable time slots
- appointment booking that cannot double-book a doctor (database-enforced), with rescheduling, cancellation and a role-based status workflow
- consultations (clinical notes, physiotherapy assessment, vitals) and prescriptions, with full revision history
- a medicine catalogue for prescribing
- clinic assets (inventory, maintenance schedule, repair log) and expenses for admins; logging a repair creates its expense

**Stack:** Node.js (≥ 18), Express 5, PostgreSQL (`pg`), `jsonwebtoken`, `bcryptjs`, Joi, `helmet`, `cors`, `express-rate-limit`, `dotenv`, `nodemailer` (optional SMTP).

---

## 1. Setup

### Prerequisites
- Node.js 18 or later.
- A PostgreSQL database `physiotherapy_clinic` that already has the existing tables: `roles`, `users`, `user_roles`, `doctor_profiles` and `patient_profiles`.

### Install
```bash
npm install
```

### Configure environment
Create a `.env` file in the project root. **Never commit it**; `.gitignore` already excludes it. You can also save the same template as `.env.example` for your team.

```dotenv
PORT=5000
NODE_ENV=development
DATABASE_URL=postgresql://postgres:password@localhost:5432/physiotherapy_clinic
# Cloud databases: usually DB_SSL=true (see "Connecting to a cloud PostgreSQL")
DB_SSL=false
DB_SSL_REJECT_UNAUTHORIZED=true
# Optional path to the provider's CA bundle (e.g. AWS RDS global-bundle.pem)
DB_SSL_CA=
DB_CONNECT_TIMEOUT_MS=10000

# Generate each secret: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
# Minimum 32 characters; the two secrets must be different.
JWT_ACCESS_SECRET=your_access_secret
JWT_REFRESH_SECRET=your_refresh_secret

JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
JWT_ISSUER=physioclinic-api
JWT_AUDIENCE=physioclinic-app

BCRYPT_SALT_ROUNDS=12

# Browser origins allowed by CORS (comma-separated). Mobile apps are not affected.
CORS_ORIGINS=
# Production behind a proxy/load balancer: TRUST_PROXY=1 and FORCE_HTTPS=true
# (on Vercel, leave TRUST_PROXY out: it defaults to 1 there)
TRUST_PROXY=false
FORCE_HTTPS=false

OTP_EXPIRES_MINUTES=10
OTP_MAX_ATTEMPTS=5
RESET_TOKEN_EXPIRES_MINUTES=15

# Optional SMTP. Without SMTP_HOST, emails are printed to the console in development.
# smtp.ethereal.email is a test-only service: mail is captured (a Preview URL is logged) and never
# reaches real inboxes. For real delivery use your provider's SMTP, and set SMTP_FROM to an address
# that account is allowed to send as (port 465 needs SMTP_SECURE=true).
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=PhysioClinic <no-reply@physioclinic.local>

# Appointment scheduling. All dates/times are wall-clock values in this timezone.
CLINIC_TIMEZONE=Asia/Kolkata
APPOINTMENT_SLOT_MINUTES=30
# Patients may cancel/reschedule only up to this many hours before the start (staff are exempt).
PATIENT_CHANGE_CUTOFF_HOURS=2
BOOKING_MAX_DAYS_AHEAD=90

# Swagger UI at /api-docs. Unset = on in development, off in production.
SWAGGER_ENABLED=
```

The server validates the environment at startup. It exits with a clear message if a required variable is missing or a secret is too weak.

### Check the database connection
```bash
npm run db:check
```
This runs the connection step by step: URL → DNS → TCP → PostgreSQL login → schema. It shows which step fails and why. The password is never printed and every query is read-only.

### Connecting to a cloud PostgreSQL
`Connection terminated due to connection timeout` means this computer cannot reach the database host at all. To fix it:

1. **Use pgAdmin's connection details.** In pgAdmin, open **Server → Properties → Connection** and copy the host, port, maintenance database and username into `DATABASE_URL`:
   `postgresql://USER:PASSWORD@HOST:PORT/physiotherapy_clinic`
   Special characters in the password must be URL-encoded: `@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`.
2. **Allow your IP** in the provider's firewall:
   - **Azure Database for PostgreSQL (Flexible Server):** Networking → *Add current client IP address*. Set `DB_SSL=true`.
   - **AWS RDS:** add an inbound rule for port 5432 from your IP to the instance's security group. Set `DB_SSL=true` and `DB_SSL_CA` to the downloaded RDS `global-bundle.pem`.
   - **Supabase / Neon / DigitalOcean:** use the provider's connection string with `DB_SSL=true`. Serverless databases can be slow to wake, so you may need `DB_CONNECT_TIMEOUT_MS=30000`.
3. **VPNs and proxies:** Cloudflare WARP, corporate VPNs and office firewalls often block outbound port 5432. Turn them off temporarily, or try another network.
4. If pgAdmin **on this same computer** connects but the API doesn't, the values in `.env` differ from pgAdmin's. Compare host, port and username.

Set `DB_SSL_REJECT_UNAUTHORIZED=false` only for a server with a self-signed certificate.

### Run the migration
```bash
npm run migrate
```

`migrations/001_auth_tables.sql` is **additive and idempotent**. It does not recreate any existing table. It:

| Change | Purpose |
|---|---|
| `refresh_tokens` table | SHA-256 hashes of refresh tokens, with expiry, revocation and rotation link |
| `password_reset_otps` table | Hashed OTPs, attempt counter and a hashed one-time reset token |
| `patient_code_seq` sequence | Unique patient codes such as `PT-2026-000042` |
| `users.must_change_password` column | Flags temporary passwords set by an admin |
| `idx_users_lower_email` index | Case-insensitive email lookups |
| Seeds roles `Admin`, `Doctor`, `Receptionist`, `Patient` | Only if they are missing (`ON CONFLICT DO NOTHING`) |

`migrations/002_appointments.sql` is also additive and idempotent. The appointment tables already exist; it only adds what the appointment module needs:

| Change | Purpose |
|---|---|
| `btree_gist` extension (schema `extensions`) | Lets one constraint combine "same doctor" with "overlapping time" |
| `appointments_no_overlap` exclusion constraint | A doctor can never hold two overlapping active appointments, even under concurrent requests. Cancelled rows don't count, so cancelling frees the slot. |
| `appointments.cancellation_reason`, `cancelled_at`, `cancelled_by` | Who cancelled, when and why |
| `appointment_reschedule_history` table | Old and new date/time, reason and who changed it (the appointment keeps its ID) |
| Indexes on `appointment_status_history(appointment_id)`, `appointment_reschedule_history(appointment_id)`, `doctor_availability(doctor_id, day_of_week)`, `appointments(patient_id, appointment_date)` | History look-ups, slot generation and patient overlap checks |

`migrations/003_consultations_prescriptions.sql` is additive and idempotent too. The tables `consultations`, `patient_vitals`, `medicines`, `prescriptions` and `prescription_items` already exist; it adds:

| Change | Purpose |
|---|---|
| `consultations.mobility_assessment` (JSONB), `version`, `completed_at`, `created_by`, `updated_by` | Physiotherapy assessment (range of motion, gait, strength…), revision counter and audit |
| `consultation_versions` table | Full content of every replaced version of a completed consultation, with who changed it and why |
| `prescriptions.version`, `updated_at`, `created_by`, `updated_by` | Revision counter and audit |
| `prescription_versions` table | Same as above for prescriptions, including the items |
| `medicines.category`, `updated_at` | Category used by the app; last change |
| Indexes on consultations, prescriptions, items, vitals, versions and `LOWER(medicine_name)` | Scoped lists, look-ups and duplicate-name checks |

No unique constraint is added to existing data, so rows already in the database cannot make it fail.

`migrations/004_receptionist_profiles.sql` creates `receptionist_profiles` (`receptionist_id`, `user_id`, `shift`, `joined_on`). It also backfills a profile for every existing user with the Receptionist role, using the account creation date as the joining date.

`migrations/005_assets_expenses.sql` creates `assets`, `expenses` and `asset_repairs`, with indexes for their filters. `asset_repairs.expense_id` links a repair to the expense it created. The allowed categories, statuses and payment modes are CHECK constraints; they must match `src/config/asset-expense.js`.

Applied files are recorded in `schema_migrations`, so it is safe to run the command again.

### Create the first administrator
There is **no public admin registration endpoint**. Create the first admin from the command line:

```bash
npm run create-admin
# prompts for full name, email, phone (optional) and a hidden password
```

Non-interactive example (CI or server):
```bash
ADMIN_PASSWORD='Str0ng@Passw0rd' npm run create-admin -- --name "Clinic Admin" --email admin@physioclinic.com --phone 9876543210
```

The script refuses to run when an admin already exists. Pass `--force` to add another one.

### Start the server
```bash
npm run dev     # nodemon
npm start       # production
```
Health check: `GET http://localhost:5000/health`
API docs (Swagger UI): `http://localhost:5000/api-docs`

### Deploy to Vercel
Vercel runs `src/app.js` as a single function; `vercel.json` selects the Express preset. `src/server.js` is only used when you run the server yourself.

1. Import the repository in Vercel. Use Node.js 22 or later (**Project → Settings → Node.js Version**); some dependencies require it.
2. Under **Project → Settings → Environment Variables**, set:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | A database reachable from the internet, not `localhost`. Use the provider's *pooled* connection string if it has one. |
   | `DB_SSL` | `true` for most cloud databases |
   | `DB_POOL_MAX` | A small number such as `5`; each running instance opens its own pool |
   | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Two different secrets of at least 32 characters |
   | `SWAGGER_ENABLED` | `true` to publish the docs at `/api-docs`. Anyone who can open the site can then read them. |
   | `SMTP_*` | Needed for password-reset and account emails |
   | `CORS_ORIGINS` | Only if a browser app on another domain calls the API |

   Don't set `NODE_ENV` (Vercel sets it to `production`). `TRUST_PROXY` defaults to `1` on Vercel.
3. Allow connections from Vercel in the database firewall.
4. Run `npm run migrate` and `npm run create-admin` from your own computer, with `DATABASE_URL` pointing at that database.
5. Deploy, and redeploy after changing any variable. Then check `/health` and `/api-docs`.

Troubleshooting:
- **Every URL fails, including `/api-docs`:** a required variable is missing or invalid. The function log shows `Invalid environment configuration` and names it.
- **Only `/api-docs` returns 404:** `SWAGGER_ENABLED` is not `true` for that environment (Production or Preview), or you haven't redeployed.
- **The site asks for a Vercel login:** Deployment Protection is on for the project.

---

## 2. API reference

Base URL: `http://localhost:5000/api/v1`

| Method | Endpoint | Access | Description |
|---|---|---|---|
| POST | `/auth/register` | Public | Patient self-registration |
| POST | `/auth/login` | Public | Login for all roles |
| POST | `/auth/refresh-token` | Public (refresh token) | Rotate tokens |
| POST | `/auth/logout` | Bearer | Revoke the refresh token (or all sessions) |
| GET | `/auth/me` | Bearer | Current user, roles, profiles and status |
| POST | `/auth/change-password` | Bearer | Change password and revoke all sessions |
| POST | `/auth/forgot-password` | Public | Send a 6-digit OTP (generic response) |
| POST | `/auth/verify-otp` | Public | Exchange the OTP for a short-lived `reset_token` |
| POST | `/auth/reset-password` | Public | Reset with `reset_token`, or with `email` + `otp` |
| POST | `/admin/doctors` | Admin | Create a doctor account and profile |
| POST | `/admin/receptionists` | Admin | Create a receptionist account (optional `shift`, `joined_on`); also returns `receptionist_profile` |
| POST | `/receptionists` | Admin | Same, returning the receptionist record |
| GET | `/receptionists` | Admin | `page`, `limit`, `search` (name, email, phone), `is_active`, `shift`, `sort=newest\|oldest\|name` |
| GET | `/receptionists/:receptionistId` | Admin | Account and work details (`shift`, `joined_on`, `status`) |
| PUT | `/receptionists/:receptionistId` | Admin | Partial update of `full_name`, `email`, `phone`, `profile_image`, `shift`, `joined_on`. Email/phone in use → 409 |
| PATCH | `/receptionists/:receptionistId/status` | Admin | `{ "is_active": false }` deactivates and signs them out everywhere |
| GET | `/admin/users` | Admin | List users: `page`, `limit`, `role`, `is_active`, `search` |
| GET | `/admin/users/:userId` | Admin | User details with roles and profiles |
| PATCH | `/admin/users/:userId/status` | Admin | `{ "is_active": false }` deactivates the user and revokes their sessions |

**Patients, doctors and appointments.** Access is decided by the **active role** chosen at login (`active_role`), and records are scoped to it. Anything outside your scope returns **404**, so IDs can't be probed. A patient's `patient_id` and a doctor's `doctor_id` always come from the access token, never from the request.

| Method | Endpoint | Access | Description |
|---|---|---|---|
| POST | `/patients` | Admin, Receptionist | Register a patient. `password` is optional: without it a temporary password is generated, returned once and e-mailed. The patient must change it at first login. |
| GET | `/patients` | Admin, Receptionist | `page`, `limit`, `search` (name, patient code, phone, email), `gender`, `is_active`, `sort=newest\|oldest` |
| GET | `/patients/me` | Patient | Own profile plus `assigned_doctors` |
| GET | `/patients/:patientId` | Admin, Receptionist, Doctor\*, Patient (self) | Personal, contact and emergency details, registration date, account status |
| PUT | `/patients/:patientId` | Admin, Receptionist, Patient (self) | Partial update of name, phone, date of birth, gender, blood group, address and emergency contact |
| GET | `/patients/:patientId/appointments` | Admin, Receptionist, Doctor\*, Patient (self) | History with `from_date`, `to_date`, `status`, pagination |
| GET | `/doctors` | Any role | Active doctors (`search`, `specialization`) |
| GET | `/doctors/:doctorId/availability` | Any role | Weekly schedule |
| PUT | `/doctors/:doctorId/availability` | Admin, Doctor (own only) | Replace the weekly schedule. `is_available: false` rows are breaks. A doctor sending another doctor's ID gets 404. |
| GET | `/doctors/:doctorId/available-slots?date=` | Any role | Free future slots (`available_slots`), plus the full grid with an `available` flag (`slots`) |
| GET / POST / DELETE | `/clinic-holidays`, `/clinic-holidays/:holidayId` | Read: any role. Write: Admin | Days the clinic is closed |
| POST | `/appointments` | Patient (self), Receptionist, Admin | Book |
| GET | `/appointments` | Admin, Receptionist | Filters: `patient_id`, `doctor_id`, `appointment_date`, `from_date`, `to_date`, `status`, `appointment_type`; pagination |
| GET | `/appointments/my-appointments` | Patient (own), Doctor (assigned) | `period=upcoming\|past\|today`, `status`, `from_date`, `to_date` |
| GET | `/appointments/today` | Admin, Receptionist (all), Doctor (own) | Today's list by start time, with counts per status |
| GET | `/appointments/calendar?from_date&to_date` | All roles (scoped) | Grouped by date, at most 62 days |
| GET | `/appointments/:appointmentId` | Admin, Receptionist, assigned Doctor, owning Patient | Details, booking info, status and reschedule history |
| PATCH | `/appointments/:appointmentId/reschedule` | Admin, Receptionist, Patient (own) | New date and time; same appointment ID |
| PATCH | `/appointments/:appointmentId/cancel` | Admin, Receptionist, Patient (own) | `{ "cancellation_reason" }`; frees the slot |
| PATCH | `/appointments/:appointmentId/status` | Admin, Receptionist, assigned Doctor | `{ "status", "remarks" }`, following the workflow below |
| POST | `/consultations` | Admin, assigned Doctor | Record the consultation for an appointment (see rules below) |
| GET | `/consultations` | Admin (all), Doctor (own), Patient (own, completed) | Filters: `patient_id`, `doctor_id`, `appointment_id`, `status`, `from_date`, `to_date` (appointment date), `sort`; pagination |
| GET | `/consultations/:consultationId` | Admin, assigned Doctor, owning Patient once completed | Clinical notes, symptoms, mobility assessment, vitals, appointment, patient, doctor and prescription summary |
| PUT | `/consultations/:consultationId` | Admin, assigned Doctor | Partial update; `revision_reason` required once completed |
| PATCH | `/consultations/:consultationId/complete` | Admin, assigned Doctor | Completes the consultation (and the appointment if it is In Consultation) |
| GET | `/consultations/:consultationId/history` | Same as GET | Every version, newest first, with who changed it and why |
| POST | `/prescriptions` | Admin, assigned Doctor | `{ consultation_id, items[], general_instructions }`; one per consultation |
| GET | `/prescriptions` | Admin (all), Doctor (own), Patient (own, completed consultations) | With items. Filters: `patient_id`, `doctor_id`, `consultation_id`, `from_date`, `to_date` (prescribed date), `sort`; pagination |
| GET | `/prescriptions/:prescriptionId` | Same as list | Everything needed for the Rx pad: items, instructions, doctor qualification and registration number, patient code, gender and date of birth |
| PUT | `/prescriptions/:prescriptionId` | Admin, assigned Doctor | Change instructions and/or replace all items; `revision_reason` required once the consultation is completed |
| GET | `/prescriptions/:prescriptionId/history` | Same as GET | Every version with its items |
| GET | `/medicines` | Admin, Doctor | Active catalogue: `search`, `medicine_type`, `category`, `include_inactive` (Admin); pagination |
| GET | `/medicines/:medicineId` | Admin, Doctor | Inactive medicines are 404 for doctors |
| POST / PUT | `/medicines`, `/medicines/:medicineId` | Admin | Create / partial update. Names are unique, case-insensitive (409) |
| PATCH | `/medicines/:medicineId/status` | Admin | `{ "is_active": false }`. Medicines are never deleted; inactive ones can't be prescribed |

\* A doctor can only see a patient they have a non-cancelled appointment with, and only their own appointments with that patient.

Receptionists have no access to consultations, prescriptions or the medicine catalogue (403).

**Assets** (active role Admin; any other role gets 403)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| GET | `/assets` | Admin | `page`, `limit`, `search` (name, category, location), `category`, `status`, `maintenance_due=true` (within 7 days), `sort=name\|newest\|next_maintenance`. Also returns `stats` |
| POST | `/assets` | Admin | Create. Only `name` and `category` are required |
| GET | `/assets/:assetId` | Admin | Asset with `repairs` and `linked_expenses`, newest first |
| PUT | `/assets/:assetId` | Admin | Partial update; `null` clears an optional field |
| PATCH | `/assets/:assetId/status` | Admin | `{ "status": "Needs repair" }`. Assets are never deleted; set `Retired` instead |
| POST | `/assets/:assetId/maintenance-done` | Admin | Optional `{ "date" }` (default today). Next maintenance = date + interval |
| POST | `/assets/:assetId/repairs` | Admin | Log a repair and create its expense. Returns `{ asset, repair, expense }` |

**Expenses** (active role Admin; any other role gets 403)

| Method | Endpoint | Access | Description |
|---|---|---|---|
| GET | `/expenses` | Admin | Newest first. `page`, `limit`, `from_date`, `to_date`, `category`, `payment_mode`, `is_recurring`, `asset_id`, `search` (title, note). Also returns `stats` |
| POST | `/expenses` | Admin | Create. `title`, `category` and `amount` are required |
| GET | `/expenses/:expenseId` | Admin | One expense with `asset` (`{ asset_id, name }` or `null`) |
| PUT | `/expenses/:expenseId` | Admin | Partial update; limited for repair expenses (see rules below) |
| DELETE | `/expenses/:expenseId` | Admin | Delete. 409 if the expense was created from a repair |

Paginated lists return `data.<items>` and `data.pagination` (`{ page, limit, total, totalPages }`).

### Appointment rules
- **Time:** dates are `YYYY-MM-DD` and times `HH:MM` (24-hour), in `CLINIC_TIMEZONE` (default `Asia/Kolkata`). "Today", "past" and the cut-offs use the clinic's clock, not the server's.
- **Slots:** `APPOINTMENT_SLOT_MINUTES` (default 30) steps through each working window. `end_time` is optional when booking and defaults to one slot; an appointment can last at most 4 hours.
- **Booking** runs in one transaction. Checks, in order:
  1. The patient is active and the doctor is active.
  2. The date is not in the past, not more than `BOOKING_MAX_DAYS_AHEAD` ahead, and not a clinic holiday.
  3. The time lies inside one of the doctor's working windows for that weekday and doesn't touch a break.
  4. Neither the doctor nor the patient has an overlapping active appointment.

  The `appointments_no_overlap` exclusion constraint is the real guarantee. If two requests race for the same slot, one commits and the other gets **409** "The selected appointment slot is no longer available".
- **Rescheduling and cancelling:**
  - Only `Booked` or `Confirmed` appointments can be rescheduled, and rescheduling sets them back to `Booked`.
  - Staff may also cancel `Checked In`.
  - `Completed` appointments can't be cancelled or rescheduled, and cancelling twice returns 409.
  - Patients must act at least `PATIENT_CHANGE_CUTOFF_HOURS` (default 2) before the start. After that they must contact the clinic.
- **Status workflow** (every change is written to `appointment_status_history` with `changed_by` and remarks):

  | Change | Allowed roles |
  |---|---|
  | Booked → Confirmed | Admin, Receptionist, Doctor |
  | Confirmed → Checked In | Admin, Receptionist |
  | Checked In → In Consultation | Admin, Doctor |
  | In Consultation → Completed | Admin, Doctor |
  | Booked / Confirmed → Cancelled | Admin, Receptionist |
  | Booked / Confirmed → No Show | Admin, Receptionist, Doctor |

  Timing rules for the changes above:
  - Checked In, In Consultation and Completed can only be set on or after the appointment date.
  - No Show can only be set after the start time.

  Receptionists can never set clinical statuses. An Admin can make any other change, or ignore the timing rules, as an override; `remarks` are then required, and the history entry is marked `[Admin override]`.
- **Holidays:** adding a holiday doesn't cancel appointments already booked that day. The response returns `affected_appointments` so staff can follow up.

### Consultation and prescription rules
- **Creating a consultation:**
  - The appointment must be `Checked In`, `In Consultation` or `Completed` (late documentation), and only one consultation per appointment is allowed (409).
  - A doctor can only record one for their own appointment, on or after the appointment date. An Admin may record one earlier.
  - `patient_id` and `doctor_id` always come from the appointment.
  - A `Checked In` appointment moves to `In Consultation` in the same transaction, and the move is written to the appointment's status history.
  - The consultation starts `In Progress`, or `Draft` if requested.
- **Completing:** `PATCH /consultations/:id/complete` needs at least a `chief_complaint` or a `diagnosis`. If the appointment is `In Consultation`, it moves to `Completed`. Only from this point can the patient see the consultation and its prescription.
- **Revisions:** before completion, consultations and their prescriptions are edited in place. After completion, every change needs a `revision_reason`. The current content is saved to `consultation_versions` / `prescription_versions`, `version` goes up by one, and the record keeps its ID. `GET …/history` returns every version, newest first. A completed consultation can't go back to Draft or In Progress.
- **Prescriptions:** one per consultation; the consultation must be `In Progress` or `Completed`. Each prescription has 1–30 items. An item either refers to a catalogue medicine (`medicine_id`), which must be active, or is free text (`medicine_name`). For a catalogue item, the catalogue name at the time of prescribing is stored, so renaming a medicine later doesn't change old prescriptions. `dosage`, `frequency` and `duration` are required. On PUT, `items` replaces the whole list. `prescribed_date` is the clinic's date when the prescription was created.
- **Vitals** (`blood_pressure` like `120/80`, `pulse_rate`, `temperature` °C, `weight` kg, `height` cm, `pain_level` 0–10) are stored in `patient_vitals`, one row per consultation. An update changes only the fields that are sent.

### Asset and expense rules
- **Allowed values** (case-sensitive):
  - Asset category: `Fans`, `Beds`, `AC`, `Inverter`, `Tables`, `Chairs`, `Machines`
  - Asset status: `Active`, `Needs repair`, `Under maintenance`, `Retired`
  - Expense category: `Electricity`, `Maintenance`, `Food`, `Stationery`, `Purchases`, `Infrastructure`, `Equipment`
  - Payment mode: `UPI`, `Cash`
- **Money** has at most 2 decimals; more is a 422, not rounded.
- **Maintenance:** without a `next_maintenance_date`, a new asset gets `purchase_date` (or today) + `maintenance_interval_days` (default 90). Changing the interval later doesn't move the date. `days_to_maintenance` is negative when overdue; `maintenance_due_soon` is true from 0 to 7 days.
- **Dates:** `warranty_until` and `next_maintenance_date` can't be before `purchase_date`. Purchase, repair, maintenance and expense dates can't be in the future.
- **Repairs:** the repair and its `Maintenance` expense are saved in one transaction. A zero-cost repair (e.g. under warranty) creates no expense. `mark_active: true` sets the asset to `Active`, unless it is `Retired`.
- **Repair expenses** must keep matching the repair log: they can't be deleted, and only `payment_mode`, `has_bill` and `note` can be changed. Sending any other field is a 409, even with an unchanged value.
- **`stats`** in both lists covers all records, not just the current page or filters. `month_total` is the sum for the current clinic month.

### Interactive docs (Swagger)
Swagger UI is served at `http://localhost:5000/api-docs`, and the raw OpenAPI 3 spec is at `/api-docs/openapi.json` (you can import it into Postman or a client generator).

To call protected endpoints from the UI:
1. Run **POST /auth/login** with **Try it out**.
2. Copy `data.access_token` from the response.
3. Click **Authorize** and paste the token without the `Bearer ` prefix. The token is kept across page reloads.

The docs are on by default outside production. In production, including on Vercel, they are off unless you set `SWAGGER_ENABLED=true`. The spec lives in `src/docs/openapi.js` (auth and admin) and `src/docs/paths/*.js` (patients, doctors, appointments, consultations, prescriptions, medicines, receptionists, assets, expenses). Update it when you add or change a route or validator.

A ready-made Postman collection ("PhysioClinic API") is in `postman/PhysioClinic-Auth.postman_collection.json`, with folders Auth, Admin, Receptionists, Doctors & Schedules, Patients, Appointments, Medicines, Consultations & Prescriptions and Assets & Expenses. Logins save tokens, and create requests save IDs (`doctor_id`, `patient_id`, `appointment_id`, …), into collection variables automatically. Suggested order:
1. Admin > Admin Login, Create Doctor, Create Receptionist. These save the staff temporary passwords.
2. Auth > Register Patient, then Login.
3. Doctors & Schedules > Receptionist Login, Doctor Login, Set Doctor Availability.
4. Patients, then Appointments. Set `appointment_date` to an upcoming working day first.
5. Medicines, then Consultations & Prescriptions, in order. This folder books its own appointment and checks it in with an Admin override, so it works for any upcoming `appointment_date`.
6. Assets & Expenses, in order. It only needs Admin Login.

### Response format
```json
{ "success": true,  "message": "Login successful", "data": { } }
{ "success": false, "message": "Validation failed", "errors": [ { "field": "email", "message": "email must be a valid email", "location": "body" } ] }
```

| Status | Meaning |
|---|---|
| 200 / 201 | Success / created |
| 400 | Invalid request (malformed JSON, wrong current password, invalid OTP) |
| 401 | Missing, invalid or expired token; wrong credentials |
| 403 | Deactivated account, or a role you are not allowed to use |
| 404 | Not found |
| 409 | Duplicate email, phone or registration number |
| 422 | Validation failed |
| 429 | Rate limit exceeded |
| 500 | Internal server error |

### Examples

**Register patient**: `POST /auth/register`
```json
{
  "full_name": "Jane Doe",
  "email": "jane.doe@example.com",
  "phone": "9876543210",
  "password": "Password@123",
  "confirm_password": "Password@123",
  "date_of_birth": "1990-05-10",
  "gender": "Female",
  "blood_group": "O+",
  "address": "12 Main Street, Chennai",
  "emergency_contact_name": "John Doe",
  "emergency_contact_phone": "9876543211"
}
```
Sending `role`, `role_id`, `roles` or `is_active` is rejected with 422. Every self-registered user gets the Patient role.

**Login**: `POST /auth/login`
```json
{ "email": "jane.doe@example.com", "password": "Password@123", "active_role": "Patient" }
```
`active_role` is optional and must be one of the user's assigned roles, otherwise the response is 403. When it is omitted, the highest role is used, in the order Admin > Doctor > Receptionist > Patient.

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": { "user_id": 1, "full_name": "Jane Doe", "email": "jane.doe@example.com", "phone": "9876543210",
              "profile_image": null, "roles": ["Patient"], "active_role": "Patient", "must_change_password": false },
    "access_token": "…", "refresh_token": "…", "token_type": "Bearer", "expires_in": 900, "refresh_expires_in": 604800
  }
}
```

**Access-token claims:** `user_id`, `email`, `full_name`, `phone`, `profile_image`, `is_active`, `must_change_password`, `roles`, `active_role`, `token_type`, `iat` (issued at), `exp` (expiration), plus `iss`, `aud` and `sub`. Tokens never contain passwords or medical/profile data. Claims are a snapshot taken at login/refresh; the server always re-checks the account status and roles from the database, so a deactivated user is blocked immediately even with an unexpired token.

**Create doctor** (Admin): `POST /admin/doctors`
```json
{
  "full_name": "Dr. Arun Kumar",
  "email": "arun.kumar@physioclinic.com",
  "phone": "9876500001",
  "specialization": "Orthopedic Physiotherapy",
  "qualification": "BPT, MPT (Ortho)",
  "experience_years": 8,
  "registration_number": "TNPC-2018-00123",
  "consultation_fee": 600
}
```
The response includes `temporary_password`, which is shown once. If SMTP is configured it is also emailed. The account has `must_change_password: true` until the doctor calls `/auth/change-password`.

**Password reset flow**
1. `POST /auth/forgot-password` `{ "email": "…" }`. The response is always the same. The OTP is emailed, or printed to the server console in development without SMTP.
2. `POST /auth/verify-otp` `{ "email": "…", "otp": "123456" }` returns `{ "reset_token": "…", "expires_in": 900 }`.
3. `POST /auth/reset-password` `{ "reset_token": "…", "new_password": "…", "confirm_password": "…" }`.
   Alternatively, skip step 2 and send `{ "email", "otp", "new_password", "confirm_password" }`.

---

## 3. Security design

- **Passwords**
  - Hashed with bcryptjs (`BCRYPT_SALT_ROUNDS`, default 12).
  - Policy: 8–64 characters, with uppercase, lowercase, a digit and a special character.
  - Password hashes are never selected into API responses.
- **SQL**: every query is parameterized (`$1, $2…`). Multi-table writes run in one transaction (`withTransaction` in `src/config/db.js`).
- **JWT**
  - HS256 is pinned.
  - Access and refresh tokens use separate secrets, and both check issuer and audience.
  - `token_type` is checked, so a refresh token cannot be used as an access token and vice versa.
- **Refresh tokens**
  - Only SHA-256 hashes are stored.
  - Each refresh rotates the token and revokes the previous one.
  - Presenting a token that was already rotated is treated as theft: **all** of that user's sessions are revoked.
  - Tokens are also revoked on logout, password change, password reset and account deactivation.
- **Live account checks**: `authenticateToken` re-reads the user's status and roles from the database on every request, so deactivation and role removal take effect immediately.
- **Login**
  - Unknown emails and wrong passwords get the same 401 message.
  - For unknown emails a dummy bcrypt comparison runs, so response time doesn't reveal which emails exist.
- **Rate limiting**
  - login: 10 failed attempts per IP + email, and 50 per IP, every 15 minutes
  - register: 5 per hour per IP
  - password reset: 5 per 15 minutes
  - refresh: 60 per 15 minutes
- **OTP**
  - 6 digits from a CSPRNG, stored as a peppered SHA-256 hash.
  - Expires after 10 minutes; only the newest code is valid.
  - Locked after 5 wrong attempts.
  - The forgot-password response never reveals whether an email is registered.
- **Role safety**
  - The public registration endpoint can only create Patients.
  - Doctor, receptionist and admin accounts can only be created by an admin or by the CLI.
  - An admin cannot deactivate their own account.
- **HTTP hardening**
  - `helmet` security headers.
  - CORS limited to `CORS_ORIGINS`.
  - JSON body limit of 100 kB.
  - Optional `FORCE_HTTPS`.
- **HTTPS**: in production, terminate TLS at a reverse proxy or load balancer, then set `TRUST_PROXY=1` and `FORCE_HTTPS=true`.

> Rate-limit counters are kept in memory. If you run several instances, configure a shared store (e.g. `rate-limit-redis`).

---

## 4. Project structure

```
migrations/001_auth_tables.sql, 002_appointments.sql, 003_consultations_prescriptions.sql,
                  004_receptionist_profiles.sql, 005_assets_expenses.sql
postman/PhysioClinic-Auth.postman_collection.json   (all endpoints: "PhysioClinic API")
src/
  config/       env.js (validated env), db.js (pool + withTransaction), roles.js,
                appointment-status.js (statuses + transition rules), consultation-status.js,
                asset-expense.js (allowed categories, statuses, payment modes)
  controllers/  auth, admin, receptionist, patient, doctor, appointment, consultation, prescription, medicine,
                asset, expense
  services/     auth, user, token, mail, patient, doctor (schedules, holidays),
                appointment (slots, booking, workflow), actor (who is calling: patient_id / doctor_id),
                consultation (records, vitals, revisions), prescription (items, revisions), medicine (catalogue),
                receptionist (staff management), asset (inventory, maintenance, repairs), expense
  routes/       index.js, auth, admin, receptionist, patient, doctor, holiday, appointment, consultation,
                prescription, medicine, asset, expense
  middlewares/  auth, role (authorizeRoles, authorizeActiveRole), validation, error, rate-limit
  validators/   common, auth, admin, receptionist, patient, doctor, appointment, consultation, prescription, medicine,
                asset, expense
  docs/         openapi.js + helpers.js + paths/*.js (OpenAPI 3 spec), swagger.js (Swagger UI at /api-docs)
  utils/        password, jwt, response, pagination, date-time, patient-code, crypto, app-error, db-connection,
                query-builder (parameterized WHERE clauses), version-history
  scripts/      migrate.js, create-admin.js, db-check.js
  app.js        Express app
  server.js     HTTP server + graceful shutdown
```

---

## 5. Connecting the React Native app (`physioclinic`)

The mobile app is currently configured for a different backend contract. To connect it:

1. Set `API_BASE_URL` in `src/constants/config.js` to `http://10.0.2.2:5000/api/v1` (Android emulator), and set `USE_MOCK = false`.
2. Read `data.access_token` and `data.refresh_token` from login instead of `token`. Then call `/auth/refresh-token` when a request returns 401 "Access token expired".
3. Read error text from `response.data.message`, and per-field errors from `response.data.errors`.
4. The user object returns `roles` (an array) and `active_role` (for example `"Patient"`), instead of a lowercase `role`.
5. The 3-step reset flow is supported: `forgot-password` → `verify-otp` (returns `reset_token`) → `reset-password` with `reset_token`. Field names use snake_case.
6. Send `refresh_token` in the body of `/auth/logout`.

For the patient and appointment screens, the app's mock contract differs from the API as follows:

| App (mock) | API |
|---|---|
| `id`, `patientId`, `doctorId` | `appointment_id`, `patient.patient_id`, `doctor.doctor_id` (snake_case, nested) |
| `date`, `time` | `appointment_date`, `start_time` (plus `end_time`) |
| `reason` | `appointment_reason` |
| Status `pending` / `confirmed` / `waiting` / `completed` / `cancelled` | `Booked` / `Confirmed` / `Checked In` / `Completed` / `Cancelled`, plus `In Consultation` and `No Show` |
| `GET /doctors/:id/slots` returning `[{ time, available }]` | `GET /doctors/:doctorId/available-slots?date=`. Use `data.slots`: `[{ start_time, end_time, available }]`, which maps directly onto `TimeSlotSelector` |
| `GET /appointments?doctorId=…` / `?patientId=…` | `GET /appointments/my-appointments` (the token decides whose) |
| Lists returned as arrays | Lists are wrapped: `data.appointments`, `data.patients`, `data.doctors`, with `data.pagination` |
| Booking with `patientId` | Patients omit `patient_id` (taken from the token). Staff send `patient_id`. |
| Rescheduling with `PATCH /appointments/:id` | `PATCH /appointments/:id/reschedule`; cancel and status changes have their own endpoints |

For consultations, prescriptions and medicines:

| App (mock) | API |
|---|---|
| Consultation `id`, `appointmentId`, `date` | `consultation_id`, `appointment_id`, `consultation_date` (and `appointment.appointment_date`) |
| `chiefComplaints`, `comments`, `recommendations` | `chief_complaint`, `doctor_notes`, `treatment_recommendations` |
| `symptoms`, `diagnosis`, `observations` | Same names (`symptoms` is an array of strings) |
| `mobility: { rangeOfMotion, gait, strength }` | `mobility_assessment: { range_of_motion, gait, strength, posture, special_tests, notes }` |
| `painScore` | `vitals.pain_level` (plus `blood_pressure`, `pulse_rate`, `temperature`, `weight`, `height`) |
| `revise()` creating a new record with `previousVersionId` | `PUT /consultations/:id` or `PUT /prescriptions/:id`. The ID stays the same; `version` goes up and `GET …/history` returns earlier versions |
| Prescription `items[]: { medicineId, name, dosage, frequency, duration, instructions }` | `items[]: { medicine_id, medicine_name, dosage, frequency, duration, instructions }` |
| Prescription `notes` | `general_instructions` |
| Prescription `patientId` / `doctorId` look-ups for the Rx pad | Already included: `patient` (code, gender, date of birth) and `doctor` (qualification, registration number) |
| `listByPatient(id)` / `listByDoctor(id)` | `GET /consultations` / `GET /prescriptions`. The token decides whose; staff can filter with `patient_id` / `doctor_id` |
| Receptionist `id`, `name`, `phone`, `email` | `receptionist_id`, `full_name`, `phone`, `email` (from `GET /receptionists`) |
| Receptionist `shift`, `joinedOn`, `status` | `shift`, `joined_on`, `status` (`active` / `inactive`, plus `is_active`) |
| `user.receptionistId` | `profiles.receptionist.receptionist_id` in `GET /auth/me` |
| Medicine `id`, `name`, `type`, `category` | `medicine_id`, `medicine_name`, `medicine_type`, `category` (no `stock`) |
| `medicineService.search(q)` | `GET /medicines?search=q` |
