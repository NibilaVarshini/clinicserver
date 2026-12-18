# Build the Patient Chart + Own Profile API (doctor UI)

You are working in this repository: the PhysioClinic backend (Express 5, PostgreSQL, deployed on Vercel). The mobile app's doctor screens were reworked. Several of the new features have no API yet, so today their data lives only on the phone (AsyncStorage) or isn't saved at all. Build the API for them:

1. **Patient chart.** A doctor's structured physiotherapy assessment of a patient: contact extras, complaints and pain, history, examination (observation, palpation, testing), diagnosis, a treatment plan with day-wise treatment, re-evaluations, follow-ups, clinical notes and medical documents (photos or PDFs).
2. **Patient allergies and medical history.** The app already displays them, but the patient record has no such fields.
3. **Own profile.** Every user can edit their own name and phone. A doctor can also edit their professional details. Every user can upload a profile photo.

Uploaded files are stored in **Vercel Blob**.

Read these first and copy their patterns exactly. Don't invent new ones.
- **Patient module:** `src/routes/patient.routes.js`, `src/controllers/patient.controller.js`, `src/services/patient.service.js` (`assertCanViewPatient`, `assertCanEditPatient`, `findPatient`, `buildSet`, `toIsoDate`), `src/validators/patient.validator.js`.
- **`resolveActor` and `isStaff`** in `src/services/actor.service.js`. The actor gives `doctorId` / `patientId` from the token, never from the request.
- **Consultation module**, for clinical-data access rules and how Receptionists are refused.
- **Doctor module:** `updateDoctor` in `src/services/doctor.service.js` (`USER_FIELDS`, `PROFILE_FIELDS`, the registration-number uniqueness check) and `src/validators/doctor.validator.js`.
- **Assets module**, for a recent example of the house style end to end.
- **`migrations/005_assets_expenses.sql`**, for migration style.
- **`README.md`**, `src/docs/openapi.js` and `src/docs/paths/patients.js`, for docs style.

---

## 1. House conventions (must follow)

- **Module layout:** one file each for routes, controller, service and validator for the new `patient-chart` module. Mount the chart routes **under the existing `/patients` router** (or a router mounted at `/patients/:patientId` with `mergeParams: true`, so they sit under `/patients/:patientId/...`). Put the own-profile routes in the existing auth router.
- **Auth:** `authenticateToken` on every route, then `authorizeActiveRole(...)` as listed per endpoint. Build the actor with `resolveActor(req.user)`.
- **Validation:** Joi schemas, run by `validateRequest({ params, query, body })`, which uses `stripUnknown: true`. Reuse `id`, `isoDate`, `phone`, `fullName` and `Joi` from `src/validators/common.validator.js`.
- **Responses:** `sendSuccess(res, { statusCode, message, data })`, giving the envelope `{ success, message, data }`.
- **Errors:** throw `AppError.notFound / forbidden / conflict / validation / badRequest`. Never send errors by hand. Where a status has no factory (413, 503), use `new AppError(message, status)` as the error middleware does for `entity.too.large`.
- **Database:** `db.query` and `db.withTransaction`. **Parameterised SQL only.** Use `conditionBuilder()` where filters are optional.
- **Dates:** `YYYY-MM-DD` strings in the clinic timezone. Use `clinicNow().date` for "today". Return `DATE` columns as `YYYY-MM-DD` strings (the `toIsoDate` approach).
- **Naming:** snake_case in JSON and the database; integer IDs (`BIGSERIAL`).
- **Audit:** set `created_by` / `updated_by` / `uploaded_by` to `req.user.user_id`.

### Access rules for every chart endpoint

| Active role | Read | Write |
|---|---|---|
| Admin | Any patient | Any patient |
| Doctor | Only patients they have a non-cancelled appointment with | Same |
| Patient | Own record only | **403** |
| Receptionist | **403** (no clinical data, as with consultations) | **403** |

- **Read check:** reuse `assertCanViewPatient(actor, patientId)`. Its 404 for out-of-scope patients is intended: IDs must not be probeable.
- **Receptionists:** refuse them with `authorizeActiveRole(ADMIN, DOCTOR, PATIENT)` on reads and `authorizeActiveRole(ADMIN, DOCTOR)` on writes.
- **Writes** additionally run `assertCanViewPatient` for doctors. Don't use `assertCanEditPatient`: it covers patient demographics and lets receptionists in.
- **Child rows:** a re-evaluation, follow-up, note or document ID that doesn't belong to `:patientId` is a **404**.

---

## 2. Migration: `migrations/006_patient_chart.sql`

The migration must be **additive and idempotent** (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), so `npm run migrate` can run twice without errors. Use the same header comment style as `005`.

**`patient_profiles`: new columns**

| Column | Type | Notes |
|---|---|---|
| allergies | TEXT[] NOT NULL DEFAULT '{}' | e.g. `{"Penicillin","Latex"}` |
| medical_history | TEXT[] NOT NULL DEFAULT '{}' | Past conditions, e.g. `{"Type 2 diabetes"}` |

**`patient_assessments`**: one row per patient

| Column | Type | Notes |
|---|---|---|
| assessment_id | BIGSERIAL PK | |
| patient_id | BIGINT NOT NULL UNIQUE REFERENCES patient_profiles(patient_id) | |
| data | JSONB NOT NULL DEFAULT '{}' | Shape in section 3 |
| version | INTEGER NOT NULL DEFAULT 1 | +1 on every update |
| created_by / updated_by | BIGINT REFERENCES users(user_id) | |
| created_at / updated_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**`patient_reevaluations`**

| Column | Type | Notes |
|---|---|---|
| reevaluation_id | BIGSERIAL PK | |
| patient_id | BIGINT NOT NULL REFERENCES patient_profiles(patient_id) | |
| reevaluation_date | DATE NOT NULL | |
| pain_score | SMALLINT | CHECK 0–10, nullable |
| findings | VARCHAR(2000) NOT NULL | |
| plan | VARCHAR(2000) | |
| created_by / updated_by | BIGINT REFERENCES users(user_id) | |
| created_at / updated_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**`patient_follow_ups`**

| Column | Type | Notes |
|---|---|---|
| follow_up_id | BIGSERIAL PK | |
| patient_id | BIGINT NOT NULL REFERENCES patient_profiles(patient_id) | |
| follow_up_date | DATE NOT NULL | |
| findings | VARCHAR(2000) NOT NULL | |
| next_follow_up_date | DATE | CHECK ≥ `follow_up_date` when set |
| remarks | VARCHAR(2000) | |
| created_by / updated_by | BIGINT REFERENCES users(user_id) | |
| created_at / updated_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**`patient_notes`**

| Column | Type | Notes |
|---|---|---|
| note_id | BIGSERIAL PK | |
| patient_id | BIGINT NOT NULL REFERENCES patient_profiles(patient_id) | |
| note_date | DATE NOT NULL | Defaults to the clinic's today in the service |
| text | VARCHAR(2000) NOT NULL | |
| created_by | BIGINT REFERENCES users(user_id) | |
| created_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**`patient_documents`**

| Column | Type | Notes |
|---|---|---|
| document_id | BIGSERIAL PK | |
| patient_id | BIGINT NOT NULL REFERENCES patient_profiles(patient_id) | |
| name | VARCHAR(150) NOT NULL | Display name, e.g. "MRI report" |
| blob_url | VARCHAR(1000) NOT NULL | **Never returned by the API** |
| blob_pathname | VARCHAR(500) NOT NULL | Used to delete the blob |
| content_type | VARCHAR(100) NOT NULL | |
| size_bytes | INTEGER NOT NULL | CHECK > 0 |
| uploaded_by | BIGINT REFERENCES users(user_id) | |
| uploaded_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**Indexes:** `patient_id` on each of the four child tables; `patient_reevaluations(patient_id, reevaluation_date)`, `patient_follow_ups(patient_id, follow_up_date)`.

Add a short paragraph about `006` to the README's migration section, like the ones for `002`–`005`.

---

## 3. Assessment JSON shape (`patient_assessments.data`)

These keys mirror the app's forms one to one, so keep them **exactly**. Validate them with a Joi schema that **rejects unknown keys** in this one place (`.unknown(false)` on each object, not `stripUnknown`), so a typo in the app shows up as a 422 instead of silently disappearing.

- Every text field is `Joi.string().trim().max(2000).allow('', null)`.
- Return the full shape on read: missing keys come back as `""`, or `null` for numbers, so the app never has to guess.

```json
{
  "mobile_2": "",
  "occupation": "",
  "height_cm": null,
  "weight_kg": null,
  "complaints": "",
  "pain": {
    "site": "", "onset": "", "character": "", "radiating": "", "associated": "",
    "pattern": "", "factors": "", "vas": null
  },
  "history": {
    "present": "", "past": "", "diet": "", "appetite": "", "sleep": "",
    "bowel": "", "others": "", "social": "", "family": ""
  },
  "observation": {
    "conscious": "", "build": "", "ambulation": "", "aids": "", "swelling": "",
    "effusion": "", "edema": "", "skin": "", "muscle": "", "tendon": "",
    "alignment": "", "limb_length": "", "gait": "", "posture": ""
  },
  "palpation": {
    "tenderness": "", "crepitus": "", "temperature": "", "edema": "", "skin": "",
    "bone": "", "muscle": "", "tendon": "", "ligament": "", "capsule": "", "bursa": ""
  },
  "testing": {
    "rom": "", "end_feel": "", "mmt": "", "ligament": "", "girth": "",
    "limb_length": "", "posture": "", "gait": "", "neuro": "", "special": "",
    "investigations": ""
  },
  "diagnosis": "",
  "problem_list": "",
  "treatment": {
    "goal_type": null,
    "short_term_goal": "",
    "long_term_goal": "",
    "plan": "",
    "days": []
  }
}
```

**Special fields**
- `mobile_2`: the common `phone` rule, also allowing `''` and `null`.
- `height_cm`: number 30–250, at most 1 decimal, nullable. `weight_kg`: number 1–400, at most 1 decimal, nullable.
- `pain.vas`: integer 0–10, nullable (the Visual Analogue Scale).
- `treatment.goal_type`: `short` or `long`, nullable.
- `treatment.days`: `[{ "day": 3, "treatment": "IFT 10 min, quad sets 3×10" }]`.
  - `day` is an integer ≥ 1, at most **10** when `goal_type` is `short` and **30** when it is `long`. These must match the app.
  - Days are unique and returned sorted by `day`.
  - `treatment` is text up to 2000 characters, allowing `''`.
- **Rule:** if `treatment` is sent with a non-empty `days`, `goal_type` is required. A day beyond the goal's limit is a 422 with a field error on `treatment.days[i].day`.

---

## 4. Endpoints

### Patient chart: `/patients/:patientId/...`

| Method | Path | Roles | What it does |
|---|---|---|---|
| GET | `/patients/:patientId/chart` | Admin, Doctor\*, Patient (self) | Everything the chart screen shows, in one call: `{ assessment, reevaluations, follow_ups, notes, documents }` (section 5). With no assessment row yet, `assessment` is the empty shape with `version: 0`. |
| PUT | `/patients/:patientId/assessment` | Admin, Doctor\* | Partial update, per section (see below). Upserts the row. Returns the full `assessment`. |
| POST | `/patients/:patientId/reevaluations` | Admin, Doctor\* | Body: `reevaluation_date` (required, not in the future), `findings` (required, 1–2000), `pain_score` (0–10, nullable), `plan`. 201 with the row. |
| PUT | `/patients/:patientId/reevaluations/:reevaluationId` | Admin, Doctor\* | Partial update (`.min(1)`). |
| DELETE | `/patients/:patientId/reevaluations/:reevaluationId` | Admin, Doctor\* | Delete. |
| POST | `/patients/:patientId/follow-ups` | Admin, Doctor\* | Body: `follow_up_date` (required), `findings` (required, 1–2000), `next_follow_up_date` (≥ `follow_up_date`, nullable), `remarks`. 201. |
| PUT | `/patients/:patientId/follow-ups/:followUpId` | Admin, Doctor\* | Partial update (`.min(1)`). Re-check the date order against the stored values. |
| DELETE | `/patients/:patientId/follow-ups/:followUpId` | Admin, Doctor\* | Delete. |
| POST | `/patients/:patientId/notes` | Admin, Doctor\* | Body: `text` (required, 1–2000), `note_date` (default today, not in the future). 201. |
| DELETE | `/patients/:patientId/notes/:noteId` | Admin, or the Doctor who wrote it | Others get 403. |
| POST | `/patients/:patientId/documents` | Admin, Doctor\* | **multipart/form-data**: `file` (required) and `name` (optional, 1–150, default `Medical document`). Uploads to Vercel Blob (section 6). 201 with the document. |
| GET | `/patients/:patientId/documents/:documentId/file` | Admin, Doctor\*, Patient (self) | Streams the file bytes with its `Content-Type` and `Content-Disposition: inline; filename="…"`. Runs the access check first. |
| DELETE | `/patients/:patientId/documents/:documentId` | Admin, or the Doctor who uploaded it | Deletes the row, then the blob. A blob-delete failure is logged, not returned: the row is gone either way. |
| PATCH | `/patients/:patientId/medical-info` | Admin, Doctor\* | `{ allergies?: string[], medical_history?: string[] }` (`.min(1)`). Each item is 1–150 characters, at most 50 items. Duplicates are removed case-insensitively and the first spelling is kept. Each array sent **replaces** the stored one. Returns the patient (same shape as `GET /patients/:patientId`). |

\* Doctor only for a patient they have a non-cancelled appointment with; otherwise 404.

**`PUT /patients/:patientId/assessment` semantics**
- The body is any subset of the top-level keys in section 3 (`.min(1)`).
- A **scalar** key that is sent (e.g. `diagnosis`, `height_cm`) replaces the stored value; `null` or `''` clears it.
- A **section object** that is sent (`pain`, `history`, `observation`, `palpation`, `testing`, `treatment`) **replaces that whole section**. Keys missing from it are reset to empty. The app always sends a whole section from one form, and replacing the section is how the user clears a field.
- Keys that aren't sent are left untouched.
- Run it in `db.withTransaction`: `SELECT … FOR UPDATE`, merge, then `INSERT … ON CONFLICT (patient_id) DO UPDATE`. Set `version = version + 1` (1 on first insert), `updated_by` and `updated_at = NOW()`.
- Optional optimistic locking: if the body carries `expected_version` and it doesn't match the stored version, return **409** "The assessment was changed by someone else. Reload and try again". Without `expected_version`, last write wins.

**Ordering in `GET …/chart`**
- `reevaluations`: by `reevaluation_date`, then by id, **oldest first**.
- `follow_ups`: by `follow_up_date`, then by id, oldest first.
- `notes`: newest first.
- `documents`: newest first.

The app draws the first two as tables in time order.

### Patient record: `allergies` and `medical_history`

- `GET /patients/:patientId`, `GET /patients/me` and the `GET /patients` list items now also return `allergies` and `medical_history` (arrays, never null). Add them to `PATIENT_COLUMNS`.
- `PUT /patients/:patientId` (Admin, Receptionist, Patient self) also accepts both, with the same rules as `PATCH …/medical-info`.

### Own profile: `/auth/me`

| Method | Path | Roles | What it does |
|---|---|---|---|
| PUT | `/auth/me` | Any authenticated user | Partial update (`.min(1)`) of `full_name` and `phone` for everyone. With the **Doctor** active role, also `specialization` (2–150), `qualification` (2–200), `experience_years` (0–70 integer) and `registration_number` (3–100). Returns the same payload as `GET /auth/me`. |
| POST | `/auth/me/photo` | Any authenticated user | **multipart/form-data** `file` (an image). Uploads to Vercel Blob, sets `users.profile_image` to the blob URL, then deletes the previous photo's blob if it was one of ours. Returns `{ profile_image }`. |
| DELETE | `/auth/me/photo` | Any authenticated user | Sets `profile_image` to NULL and deletes the blob. Returns `{ profile_image: null }`. |

**`PUT /auth/me` rules**
- `email`, `password`, `roles`, `active_role`, `is_active` and `profile_image` are **forbidden** (`Joi.any().forbidden()`). Email changes stay with the Admin; the photo goes through `/auth/me/photo`.
- With any role other than Doctor, sending a doctor field returns **422** with a field error ("Only doctors can set this field").
- A phone already used by another user returns **409** with a field error, like `updatePatient`.
- A registration number already used by another doctor returns **409** with a field error. Reuse the check from `updateDoctor` (case-insensitive).
- Do it in one transaction: update `users`, then `doctor_profiles` when doctor fields are sent. Update `users.updated_at`.
- Don't reissue tokens: the access token doesn't contain any of these fields.

---

## 5. Response shapes (examples)

The app's mapping will be written against these, so keep the keys exactly.

`GET /patients/:patientId/chart`:
```json
{
  "assessment": {
    "patient_id": 12,
    "version": 3,
    "data": { "...": "the full section 3 shape" },
    "updated_by": { "user_id": 7, "full_name": "Dr. Kavya Raman" },
    "updated_at": "2026-12-17T09:41:00.000Z"
  },
  "reevaluations": [
    { "reevaluation_id": 4, "reevaluation_date": "2026-12-10", "pain_score": 5, "findings": "ROM knee flexion 0–110°", "plan": "Progress to closed-chain", "created_by": { "user_id": 7, "full_name": "Dr. Kavya Raman" }, "created_at": "2026-12-10T10:02:11.000Z" }
  ],
  "follow_ups": [
    { "follow_up_id": 2, "follow_up_date": "2026-12-12", "findings": "Swelling reduced", "next_follow_up_date": "2026-12-19", "remarks": "Continue home exercises", "created_by": { "user_id": 7, "full_name": "Dr. Kavya Raman" }, "created_at": "2026-12-12T11:00:00.000Z" }
  ],
  "notes": [
    { "note_id": 9, "note_date": "2026-12-17", "text": "Patient reports better sleep.", "created_by": { "user_id": 7, "full_name": "Dr. Kavya Raman" }, "created_at": "2026-12-17T09:30:00.000Z" }
  ],
  "documents": [
    { "document_id": 5, "name": "MRI report", "content_type": "image/jpeg", "size_bytes": 812345, "file_url": "/api/v1/patients/12/documents/5/file", "uploaded_by": { "user_id": 7, "full_name": "Dr. Kavya Raman" }, "uploaded_at": "2026-12-16T15:20:00.000Z" }
  ]
}
```

- `file_url` is the API path, **never the blob URL**. The app downloads it with the bearer token.
- `PUT …/assessment` returns the `assessment` object above.
- Each POST and PUT on a child resource returns that single row, in the shape shown.
- `POST …/documents` returns the document row.

`PUT /auth/me` returns the `GET /auth/me` payload (user, roles, `active_role`, `profiles`), so the app can refresh its stored user from it.

Format details:
- `DATE` columns are `YYYY-MM-DD` strings.
- `pain_score`, `height_cm`, `weight_kg` and `vas` are numbers (convert `NUMERIC` / `SMALLINT` with `Number()`), or `null`.
- Arrays are never `null`.

---

## 6. Uploads (Vercel Blob)

- **Packages:** add `@vercel/blob` and `multer`.
  - Use `multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } })`. The cap is 4 MB because a Vercel function's request body is limited to 4.5 MB.
  - Apply multer **only on the upload routes**. The global `express.json({ limit: '100kb' })` in `src/app.js` stays as it is.
  - Upload routes run multer **after** `authenticateToken` and the role check, so anonymous callers never get a file buffered.
- **Errors:**
  - Map multer's `LIMIT_FILE_SIZE` to **413** "File is too large (max 4 MB)".
  - A missing `file` field is a **422** with a field error on `file`.
  - Any other multer error is a 400.
  - All of these go through the standard error middleware and envelope.
- **Configuration:**
  - Read `BLOB_READ_WRITE_TOKEN` in `src/config/env.js` as **optional**. The server must still start without it, for local development.
  - When it is missing, the upload, download and photo routes return **503** "File storage is not configured".
  - Add it to the README's `.env` template and to the Vercel environment variable table.
- **File types:** check the **file's first bytes**, not just the client-sent MIME type or extension.
  - Documents: JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), WebP (`RIFF....WEBP`), PDF (`%PDF`).
  - Profile photos: JPEG, PNG, WebP only.
  - Anything else returns **422** "Unsupported file type". Store the detected type as `content_type`.
- **Blob paths** (use `addRandomSuffix: true`):
  - `patients/<patient_id>/documents/<sanitised-name>`
  - `users/<user_id>/avatar`
  - Sanitise names to `[a-z0-9._-]`.
- **Privacy of medical documents** (health data):
  - If the installed `@vercel/blob` version supports **private** blobs, use private access for documents. Stream the file in `GET …/documents/:documentId/file` with the server token.
  - If it doesn't, upload them public with the random suffix. **Never put `blob_url` in any response**: stream the bytes server-side in the `/file` endpoint (fetch the blob and pipe it), so the URL never leaves the server.
  - Either way, document the choice in the README under Security design. If public blobs were used, list it as a known limitation.
- **Profile photos** are public, and their URL is stored in `users.profile_image`. This passes the existing `uri({ scheme: ['http','https'] })` validators.
- **Consistency:**
  - Upload first, then insert the row inside a transaction. If the insert fails, delete the just-uploaded blob (best effort).
  - On a photo change, delete the old blob only after the new URL is committed. Only delete URLs on our Blob store's host; never delete an external `profile_image`.

---

## 7. Docs and tooling

- Add OpenAPI paths in `src/docs/paths/patient-chart.js`, styled like `patients.js`, with the tag `Patient chart`, and register it in `src/docs/openapi.js`.
  - Describe the multipart bodies (`multipart/form-data` with `format: binary`).
  - Add `PUT /auth/me` and `POST/DELETE /auth/me/photo` to the auth paths.
  - Add `allergies` and `medical_history` to the patient schemas and to `PUT /patients/:patientId`.
- Add the new routes to the README route tables, in the same format, with the role column as in section 4. Add a "Patient chart rules" subsection that summarises sections 1 (access), 3 and 4.
- Add a "Patient chart & profile" folder to the Postman collection in `postman/`, with one request per endpoint (the uploads use form-data with a file field).

---

## 8. Out of scope

- Any change to the mobile app. It will be wired to this API separately.
- Revision history for the assessment: only `version` and `updated_by` are kept. Consultations already have full history.
- Treatment-plan session tracking (`/treatment-plans`), exercises, PDF generation, OCR.
- Uploads larger than 4 MB (they would need Vercel Blob client uploads).
- Editing notes: they are append-only; delete and re-add instead.

---

## 9. Done when

- `npm run migrate` runs twice in a row with no errors, and the new tables, columns, constraints and indexes exist.
- `node -e "require('./src/routes')"` loads, and the server starts **without** `BLOB_READ_WRITE_TOKEN` (upload routes then return 503).
- Without a token, every new route returns **401**.
- With a Receptionist token, every chart route returns **403**.
- A Doctor with no appointment with the patient gets **404**. A Doctor with a booked appointment gets 200.
- A Patient can `GET` their own chart and document files, gets **404** for another patient, and gets **403** on every write.
- `PUT …/assessment` with `{ "diagnosis": "ACL sprain" }` returns `version: 1`. A second PUT with `{ "pain": { "site": "Right knee", "vas": 6 } }` returns `version: 2`, keeps `diagnosis`, and has every other `pain` key empty. `GET …/chart` shows the same.
- These return **422** with field errors:
  - `treatment` with `goal_type: "short"` and day 11
  - `pain.vas: 11`
  - an unknown key such as `pain.sitee`
- `next_follow_up_date` before `follow_up_date` returns **422**.
- Uploading a 1 MB JPEG creates a document. Its `/file` URL streams the same bytes with `image/jpeg`. Deleting it removes the row and the blob. A 5 MB file returns **413**. A `.txt` renamed to `.jpg` returns **422**.
- `POST /auth/me/photo` sets `profile_image`, which `GET /auth/me` returns. Uploading a second photo deletes the first blob.
- These `PUT /auth/me` requests behave as stated:
  - A Doctor changing `qualification` → 200.
  - A Receptionist sending `qualification` → **422**.
  - Any user sending `email` → **422**.
  - A duplicate `registration_number` → **409**.
- `PATCH …/medical-info` with `{ "allergies": ["Latex", "latex", "Penicillin"] }` stores `["Latex", "Penicillin"]`, and `GET /patients/:patientId` returns it.
- Swagger shows the `Patient chart` tag and the new auth routes, and the README and Postman collection are updated.
