# Add the Nurse role: nurse accounts and vitals recorded before the consultation

You are working in this repository: the PhysioClinic backend (Express 5, PostgreSQL, deployed on Vercel). The mobile app now has a **Nurse** role. The clinic flow is:

1. The **receptionist** checks the patient in (`PATCH /appointments/:id/status` → `Checked In`). This already exists.
2. The **nurse** opens that appointment and records the patient's current **vitals**: blood pressure, pulse, temperature, weight, height and pain level.
3. The **doctor** taps "Start consultation". The consultation form's Vitals section is **pre-filled** with what the nurse recorded. The doctor can adjust the values, and they are saved with the consultation as today.

What has to change:
- The server has no Nurse role.
- `patient_vitals.consultation_id` is `NOT NULL`, so vitals can only be stored once a consultation exists (`saveVitals` in `src/services/consultation.service.js`).

Build the following.

Read these first and copy their patterns exactly. Don't invent new ones.
- **Receptionist module (the model for nurse accounts):** `src/routes/receptionist.routes.js`, `src/controllers/receptionist.controller.js`, `src/services/receptionist.service.js`, `src/validators/receptionist.validator.js`, the `receptionistFields` / `createReceptionist` schemas in `src/validators/admin.validator.js`, and `POST /admin/receptionists` in `src/routes/admin.routes.js`.
- **`createStaffAccount`, `getProfileIds`, `getProfiles`** in `src/services/user.service.js`.
- **`src/config/roles.js`** (`ROLES`, `ROLE_PRIORITY`) and `resolveActor` / `isStaff` in `src/services/actor.service.js`.
- **Consultation module:** `saveVitals`, `latestVitals`, `VITAL_FIELDS`, `createConsultation` in `src/services/consultation.service.js`, and the `vitals` Joi schema in `src/validators/consultation.validator.js`.
- **Appointment module:** `src/routes/appointment.routes.js`, and `toAppointment` / `getAppointment` in `src/services/appointment.service.js`.
- **`migrations/004_receptionist_profiles.sql`**, for migration style. Migrations must be idempotent.
- **`README.md`**, `src/docs/openapi.js` and `src/docs/paths/*`, for docs style.

---

## 1. House conventions (must follow)

- **Auth:** `authenticateToken`, then `authorizeActiveRole(...)` as listed per endpoint. Build the actor with `resolveActor(req.user)`.
- **Validation:** Joi with `validateRequest` (`stripUnknown: true`).
- **Responses:** the envelope `{ success, message, data }` via `sendSuccess`. Errors are thrown as `AppError.*`.
- **Database:** parameterised SQL only. Use `db.withTransaction` for multi-statement writes. snake_case. BIGSERIAL ids.
- **Dates:** clinic timezone, `clinicNow().date` for today. `DATE` columns are returned as `YYYY-MM-DD`.
- Set `recorded_by`, `created_by` and similar columns to `req.user.user_id`.
- **Do not add Nurse to `isStaff`.** `isStaff` grants booking, cancelling and status changes. A nurse gets exactly the access listed below and nothing more.

---

## 2. Migration `migrations/009_nurse_role.sql` (idempotent)

```sql
-- 1. The role
INSERT INTO roles (role_name, description)
VALUES ('Nurse', 'Records patient vitals after check-in')
ON CONFLICT (role_name) DO NOTHING;   -- use the same conflict target as 001

-- 2. Nurse work details, mirroring receptionist_profiles
CREATE TABLE IF NOT EXISTS nurse_profiles (
  nurse_id    BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL UNIQUE REFERENCES users(user_id),
  shift       VARCHAR(100),
  joined_on   DATE,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 3. Vitals can be recorded against an appointment before a consultation exists
ALTER TABLE patient_vitals
  ADD COLUMN IF NOT EXISTS appointment_id BIGINT REFERENCES appointments(appointment_id),
  ADD COLUMN IF NOT EXISTS recorded_by    BIGINT REFERENCES users(user_id);
ALTER TABLE patient_vitals ALTER COLUMN consultation_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_patient_vitals_appointment ON patient_vitals (appointment_id);

-- Backfill appointment_id for existing rows
UPDATE patient_vitals v SET appointment_id = c.appointment_id
  FROM consultations c
 WHERE v.consultation_id = c.consultation_id AND v.appointment_id IS NULL;
```

Check how `roles.role_name` is constrained in `001_auth_tables.sql`. If it has no unique constraint, use `INSERT … SELECT … WHERE NOT EXISTS`.

---

## 3. The Nurse role in auth

- `src/config/roles.js`: `NURSE: 'Nurse'`. In `ROLE_PRIORITY`, put it after Receptionist and before Patient.
- `createStaffAccount(ROLES.NURSE, data)`: creates the user, assigns the role and inserts `nurse_profiles (user_id, shift, joined_on)`. `joined_on` defaults to `clinicNow().date`, exactly like the receptionist branch.
- `getProfileIds`: also `LEFT JOIN nurse_profiles np` and return **`nurse_id`**. `buildAuthPayload` in `auth.service.js` adds `nurse_id: profileIds.nurse_id ?? null` to `user`. The app reads `user.nurse_id` after login and refresh.
- `getProfiles`: `profiles.nurse = { nurse_id, shift, joined_on, created_at, updated_at } | null` for `GET /auth/me`.
- `resolveActor`: add `nurseId` for a Nurse, as `doctorId` is added for a Doctor.

---

## 4. Nurse accounts (Admin only), mirroring receptionists

| Method & path | Body / query | Result |
|---|---|---|
| `POST /admin/nurses` | `staffBase` + `shift`, `joined_on` (no password: generated) | `201 { nurse, temporary_password, note }` |
| `GET /nurses` | `page, limit, search (name/email/phone), is_active, shift, sort (newest/oldest/name)` | paginated list of `nurse` |
| `GET /nurses/:nurseId` | | `nurse` |
| `PUT /nurses/:nurseId` | partial: `full_name, email, phone, profile_image, shift, joined_on` (≥ 1 field; email/phone stay unique) | `nurse` |
| `PATCH /nurses/:nurseId/status` | `{ is_active }` | `nurse` |

The `nurse` object is shaped like the receptionist one: `{ nurse_id, user_id, full_name, email, phone, profile_image, is_active, shift, joined_on, created_at, updated_at }`.

Create `nurse.routes.js`, `nurse.controller.js`, `nurse.service.js` and `nurse.validator.js` as copies of the receptionist files, with every table, column and message renamed. Mount the router at `/nurses` in `src/routes/index.js`. Add `POST /admin/nurses` next to `POST /admin/receptionists`.

---

## 5. Vitals before the consultation

### 5.1 `PUT /appointments/:appointmentId/vitals`

- **Roles:** `authorizeActiveRole(ADMIN, NURSE)`.
- **Body:** the existing consultation `vitals` Joi schema (`blood_pressure` like `120/80`, `pulse_rate` 20–250, `temperature` 30–45, `weight` 0.5–500, `height` 20–272, `pain_level` 0–10 integer). Require at least one field: `.min(1)` with the message "Send at least one vital".
- **Rules, in a transaction, locking the appointment `FOR UPDATE`:**
  - 404 if the appointment does not exist.
  - The appointment must be `Checked In` **and** have no consultation. Otherwise send `409` "Vitals can only be recorded after check-in and before the consultation starts". An **Admin** may also record while the appointment is `In Consultation`.
  - Upsert **one** row per appointment: the row where `appointment_id = $1 AND consultation_id IS NULL`.
    - If it exists, `UPDATE` only the fields sent. A blank string becomes NULL (`blankToNull`, as `saveVitals` does). Also set `recorded_by` and `recorded_at = NOW()`.
    - If it doesn't, `INSERT (appointment_id, patient_id, …fields, recorded_by, recorded_at)` with `patient_id` taken from the appointment.
- **Response:** `200` with `data` = the vitals object from 5.2.

### 5.2 Vitals on `GET /appointments/:appointmentId`

Add `vitals` to the appointment detail response (not to the lists):

```json
"vitals": {
  "blood_pressure": "120/80", "pulse_rate": 72, "temperature": 36.8,
  "weight": 64, "height": 168, "pain_level": 4,
  "recorded_at": "2026-12-18T09:12:00", "recorded_by_name": "Priya N"
}
```

It is the latest `patient_vitals` row for the appointment (`WHERE appointment_id = $1 ORDER BY recorded_at DESC, vital_id DESC LIMIT 1`), whether or not it is linked to a consultation yet. It is `null` when there are none. `recorded_by_name` is `users.full_name` of `recorded_by` (null for old rows). Numeric columns are returned as JSON numbers.

Who sees `vitals`: Admin, Receptionist, Doctor, Nurse. A **Patient** sees them only once the consultation is Completed, the same rule as the consultation itself.

### 5.3 Link the nurse's vitals when the doctor starts the consultation

In `createConsultation`, inside the existing transaction, right after inserting the consultation and **before** `saveVitals`:

```sql
UPDATE patient_vitals SET consultation_id = $1
 WHERE appointment_id = $2 AND consultation_id IS NULL
```

Then the existing `saveVitals(client, id, patientId, body.vitals)` runs. `latestVitals` now finds the nurse's row and updates only the fields the doctor sent. Change `saveVitals` so that its INSERT also writes `appointment_id`, and both its INSERT and UPDATE set `recorded_by`. Add the extra parameters it needs.

`GET /consultations/:id` keeps returning the vitals as today. The nurse's values now appear there too.

---

## 6. Nurse read access

| Endpoint | Change |
|---|---|
| `GET /appointments` (list) | add `NURSE`; like Receptionist, all appointments (no doctor scoping) |
| `GET /appointments/today` | add `NURSE` |
| `GET /appointments/:appointmentId` | add `NURSE`; can read any appointment |
| `GET /patients`, `GET /patients/:patientId` | add `NURSE`; the basic profile only, like Receptionist |
| `GET /doctors` | Nurse can list doctors, as every signed-in role already can; check it |

Things a Nurse must **not** get (they keep answering 403):
- the patient chart, consultations, prescriptions;
- booking, rescheduling, cancelling or status changes;
- editing patients.

Where a service decides by role (for example the appointment list's `q.add('a.doctor_id = ?', …)` scoping or `assertCanViewPatient`), handle Nurse explicitly, the same way as Receptionist.

---

## 7. Docs and tests

- Swagger: the nurse paths and schemas (`Nurse`, `CreateNurseRequest`, `UpdateNurseRequest`), `PUT /appointments/{id}/vitals` (`AppointmentVitalsRequest`, `AppointmentVitals`), and `vitals` on the appointment detail schema. Add `nurse_id` to the auth user schema.
- README:
  - the role table, the nurse routes and the vitals endpoint;
  - a "Vitals before consultation" rule paragraph;
  - the 009 migration paragraph and the migrations list.
- Check with `node -e "require('./src/routes')"` and the OpenAPI build. Then run `npm run migrate` locally and walk through:
  1. Create a nurse (`POST /admin/nurses`) and log in with the temporary password. The response user has `active_role: "Nurse"` and `nurse_id`.
  2. Receptionist checks in an appointment. The nurse sends `PUT /appointments/:id/vitals` → 200. Sending it again updates the same row.
  3. `GET /appointments/:id` returns `vitals`.
  4. The doctor sends `POST /consultations` without `vitals`. `GET /consultations/:id` shows the nurse's vitals.
  5. The nurse now sends `PUT …/vitals` → 409. Nurse `GET /patients/:id/chart` → 403.
