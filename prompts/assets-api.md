# Build the Assets + Expenses API

You are working in this repository: the PhysioClinic backend (Express 5, PostgreSQL). Add an **Admin-only** API for the clinic's **assets** and **expenses**:
- **Assets:** inventory, maintenance schedule and a repair log.
- **Expenses:** what the clinic spends.

Logging a repair on an asset must **automatically create a linked expense**.

The mobile app already has Assets and Expenses screens running on sample data. Build the API so those screens can switch to it, using the fields, value lists and behaviour described below.

Read these first and copy their patterns exactly. Don't invent new ones.
- **Receptionist module:** `src/routes/receptionist.routes.js`, `src/controllers/receptionist.controller.js`, `src/services/receptionist.service.js`, `src/validators/receptionist.validator.js`. It shows partial updates, a status PATCH, a paginated list with search, and `andWhere` + `conditionBuilder`.
- **Medicine module:** `src/routes/medicine.routes.js` and its controller, service and validator.
- **`migrations/004_receptionist_profiles.sql`**, for migration style.
- **`README.md`** (the route tables and migration notes) and **`src/docs/paths/receptionists.js`**, for the docs style.

---

## 1. House conventions (must follow)

- **Module layout:** one file each for routes, controller, service and validator, per module (`assets`, `expenses`). Mount them in `src/routes/index.js` as `router.use('/assets', …)` and `router.use('/expenses', …)`.
- **Auth:** `router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN))` on both routers. Every route is Admin-only.
- **Validation:** Joi schemas, run by `validateRequest({ params, query, body })` (which uses `stripUnknown: true`).
  - Reuse `id`, `isoDate` and `Joi` from `src/validators/common.validator.js`.
  - Reuse `paginationQuery` from `src/utils/pagination.util.js`.
- **Responses:** `sendSuccess(res, { statusCode, message, data })` from `src/utils/response.util.js`, giving the envelope `{ success, message, data }`.
  - Lists return `{ <items>, stats, pagination }`, with `pagination` from `buildPagination(page, limit, total)`.
- **Errors:** throw `AppError.notFound / conflict / validation / badRequest` from `src/utils/app-error.js`. Never send errors by hand. Express 5 forwards thrown async errors to the error middleware.
- **Database:**
  - `db.query` and `db.withTransaction` from `src/config/db.js`.
  - **Parameterised SQL only**: never interpolate request values.
  - Use `conditionBuilder()` from `src/utils/query-builder.util.js` for optional filters, and escape `LIKE` terms with `escapeLike` from `src/services/user.service.js`.
- **Dates:** `YYYY-MM-DD` strings in the clinic timezone. Use `clinicNow().date`, `addDays` and `daysBetween` from `src/utils/date-time.util.js` for "today", next maintenance and days-until. Never use the server's local `new Date()` for clinic dates.
- **Naming:** snake_case in the JSON and the database; integer IDs (`BIGSERIAL`).
- **Money:** `NUMERIC(12,2)` in the database, numbers with at most 2 decimals in the API.
- **Audit:** set `created_by` (and `updated_by` where it exists) to `req.user.user_id`.

---

## 2. Migration: `migrations/005_assets_expenses.sql`

The migration must be **additive and idempotent** (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), so `npm run migrate` can run twice without errors. Begin with the same header comment style as `004`.

Create `expenses` before `asset_repairs`, because repairs reference expenses.

**`assets`**

| Column | Type | Notes |
|---|---|---|
| asset_id | BIGSERIAL PK | |
| name | VARCHAR(150) NOT NULL | |
| category | VARCHAR(50) NOT NULL | CHECK: one of the asset categories below |
| quantity | INTEGER NOT NULL DEFAULT 1 | CHECK 1–10000 |
| location | VARCHAR(150) | |
| purchase_date | DATE | |
| cost | NUMERIC(12,2) NOT NULL DEFAULT 0 | CHECK ≥ 0 |
| status | VARCHAR(30) NOT NULL DEFAULT 'Active' | CHECK: one of the asset statuses below |
| warranty_until | DATE | |
| maintenance_interval_days | INTEGER NOT NULL DEFAULT 90 | CHECK 1–3650 |
| next_maintenance_date | DATE | |
| linked_equipment_id | VARCHAR(100) | Free text, optional |
| notes | VARCHAR(1000) | |
| created_by | BIGINT REFERENCES users(user_id) | |
| created_at / updated_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**`expenses`**

| Column | Type | Notes |
|---|---|---|
| expense_id | BIGSERIAL PK | |
| title | VARCHAR(150) NOT NULL | |
| category | VARCHAR(50) NOT NULL | CHECK: one of the expense categories below |
| amount | NUMERIC(12,2) NOT NULL | CHECK > 0 |
| is_recurring | BOOLEAN NOT NULL DEFAULT FALSE | |
| expense_date | DATE NOT NULL | |
| payment_mode | VARCHAR(10) NOT NULL DEFAULT 'UPI' | CHECK IN ('UPI','Cash') |
| asset_id | BIGINT REFERENCES assets(asset_id) | Nullable |
| has_bill | BOOLEAN NOT NULL DEFAULT FALSE | A bill photo exists on paper; upload comes later |
| note | VARCHAR(1000) | |
| created_by | BIGINT REFERENCES users(user_id) | |
| created_at / updated_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**`asset_repairs`**

| Column | Type | Notes |
|---|---|---|
| repair_id | BIGSERIAL PK | |
| asset_id | BIGINT NOT NULL REFERENCES assets(asset_id) | |
| repair_date | DATE NOT NULL | |
| cost | NUMERIC(12,2) NOT NULL | CHECK ≥ 0 |
| vendor | VARCHAR(150) | |
| note | VARCHAR(1000) | |
| expense_id | BIGINT UNIQUE REFERENCES expenses(expense_id) | The auto-created expense |
| created_by | BIGINT REFERENCES users(user_id) | |
| created_at | TIMESTAMP DEFAULT CURRENT_TIMESTAMP | |

**Indexes:** `expenses(expense_date)`, `expenses(asset_id)`, `asset_repairs(asset_id)`, `assets(next_maintenance_date)`, `assets(status)`.

Add a short paragraph about `005` to the README's migration section, like the ones for `002`–`004`.

---

## 3. Allowed values

These must match the app's dropdowns exactly, including case. Put them in a config file (e.g. `src/config/asset-expense.js`) and use it in both the CHECK constraints and the Joi `.valid(...)` lists.

- **Asset categories:** `Fans`, `Beds`, `AC`, `Inverter`, `Tables`, `Chairs`, `Machines`
- **Asset statuses:** `Active`, `Needs repair`, `Under maintenance`, `Retired`
- **Expense categories:** `Electricity`, `Maintenance`, `Food`, `Stationery`, `Purchases`, `Infrastructure`, `Equipment`
- **Payment modes:** `UPI`, `Cash`

---

## 4. Endpoints (all Admin)

### Assets: `/assets`

| Method | Path | What it does |
|---|---|---|
| GET | `/assets` | Paginated list (`page`, `limit`). Filters: `search` (name, category or location, case-insensitive), `category`, `status`, `maintenance_due=true` (next maintenance within the next 7 days, today included). `sort=name\|newest\|next_maintenance` (default `name`). Returns `{ assets, stats, pagination }`. |
| POST | `/assets` | Create. Returns 201 with the asset. |
| GET | `/assets/:assetId` | The asset, plus `repairs` (newest first) and `linked_expenses` (newest first). |
| PUT | `/assets/:assetId` | Partial update of any editable field (`.min(1)`). Returns the asset. |
| PATCH | `/assets/:assetId/status` | `{ status }`. Returns the asset. |
| POST | `/assets/:assetId/maintenance-done` | Optional `{ date }` (defaults to today, not in the future). Sets `next_maintenance_date = date + maintenance_interval_days`. Returns the asset. |
| POST | `/assets/:assetId/repairs` | Log a repair. It **auto-creates the expense**; see the rules below. Returns 201 with `{ asset, repair, expense }`. |

There is **no DELETE** for assets. They are retired through the status endpoint instead, so their history and linked expenses stay intact.

**Every asset in a response carries two computed fields:**
- `days_to_maintenance`: `daysBetween(today, next_maintenance_date)`, or `null` without a date. Negative means overdue.
- `maintenance_due_soon`: `true` when `days_to_maintenance` is between 0 and 7.

**`stats` on `GET /assets`** covers all assets, not just the current page or filter:
`{ total, active, needs_repair, maintenance_due_this_week }`. `needs_repair` counts every status other than `Active` and `Retired`.

**Create rules (`POST /assets`)**
- Required: `name` (2–150), `category`.
- Optional: `quantity` (default 1), `location`, `purchase_date` (not in the future), `cost` (≥ 0, default 0), `status` (default `Active`), `warranty_until`, `maintenance_interval_days` (default 90), `next_maintenance_date`, `linked_equipment_id`, `notes` (≤ 1000).
- If `next_maintenance_date` is missing, set it to `purchase_date + interval`, or `today + interval` when there is no purchase date.
- `warranty_until` and `next_maintenance_date`, when sent, must not be before `purchase_date`. Return 422 with a field error otherwise.

**Repair rules (`POST /assets/:assetId/repairs`)**
- Body: `repair_date` (default today, not in the future), `cost` (≥ 0, required), `vendor` (≤ 150), `note` (≤ 1000), `payment_mode` (default `Cash`), `has_bill` (default false), `mark_active` (boolean, default false).
- Do everything in **one `db.withTransaction`**. Any failure rolls back all of it.
  1. Lock the asset (`FOR UPDATE`). 404 if it doesn't exist.
  2. Insert the expense:
     - `title` = `Repair · <asset name>`
     - `category` = `Maintenance`
     - `amount` = cost
     - `expense_date` = repair_date
     - `payment_mode`, `has_bill` and `asset_id` as sent
     - `note` = `Auto from repair · <vendor>`
     - `is_recurring` = false
  3. Insert the repair with that `expense_id`.
  4. If `mark_active` is true and the status is not `Retired`, set the status to `Active`.
  5. Return `{ asset, repair, expense }`.
- A zero-cost repair (for example, under warranty) is allowed. In that case **skip the expense** (`expense: null`, `expense_id` NULL), because expenses must be > 0.

### Expenses: `/expenses`

| Method | Path | What it does |
|---|---|---|
| GET | `/expenses` | Paginated list, newest first (`expense_date DESC, expense_id DESC`). Filters: `from_date`, `to_date` (validate from ≤ to, as `listConsultationsQuery` does), `category`, `payment_mode`, `is_recurring`, `asset_id`, `search` (title or note). Returns `{ expenses, stats, pagination }`. |
| POST | `/expenses` | Create. Returns 201 with the expense. |
| GET | `/expenses/:expenseId` | One expense, with `asset: { asset_id, name } \| null`. |
| PUT | `/expenses/:expenseId` | Partial update (`.min(1)`). |
| DELETE | `/expenses/:expenseId` | Delete. **409** if it is linked to a repair (`asset_repairs.expense_id`), with the message "This expense was created from an asset repair and cannot be deleted". |

**`stats` on `GET /expenses`** covers all expenses: `{ total, month_total, recurring, one_time }`. `month_total` is the sum of `amount` for the **current clinic month** (from `clinicNow()`), as a number.

**Create and update rules**
- `title` 2–150 (required on create).
- `category` (required on create).
- `amount` > 0 with at most 2 decimals (required on create).
- `expense_date`: default today; not in the future.
- `payment_mode`: default `UPI`.
- `is_recurring`: default false.
- `has_bill`: default false.
- `note`: ≤ 1000.
- `asset_id`: optional. If it is sent but no such asset exists, return 422 with a field error on `asset_id`.
- On an expense linked to a repair, `PUT` may change only `payment_mode`, `has_bill` and `note`. Reject other fields with 409, so the repair log and the expense stay in agreement.

---

## 5. Response shapes (examples)

The app's mapping will be written against these, so keep the keys exactly.

Asset (list item and detail):
```json
{
  "asset_id": 3,
  "name": "Split AC 1.5T",
  "category": "AC",
  "quantity": 2,
  "location": "Reception + Room B",
  "purchase_date": "2024-03-18",
  "cost": 68000,
  "status": "Active",
  "warranty_until": "2027-03-18",
  "maintenance_interval_days": 120,
  "next_maintenance_date": "2026-12-18",
  "linked_equipment_id": null,
  "notes": null,
  "days_to_maintenance": 2,
  "maintenance_due_soon": true,
  "created_at": "2026-12-16T10:02:11.000Z",
  "updated_at": "2026-12-16T10:02:11.000Z"
}
```

`GET /assets/:assetId` adds:
```json
{
  "repairs": [
    { "repair_id": 2, "repair_date": "2026-06-10", "cost": 1800, "vendor": "FrostCare", "note": "Gas refill", "expense_id": 2 }
  ],
  "linked_expenses": [
    { "expense_id": 2, "title": "Repair · Split AC 1.5T", "category": "Maintenance", "amount": 1800, "expense_date": "2026-06-10", "payment_mode": "Cash" }
  ]
}
```

`POST /assets/:assetId/repairs` returns `data: { asset, repair, expense }` (`expense` is `null` for a zero-cost repair).

Expense:
```json
{
  "expense_id": 1,
  "title": "Electricity — December",
  "category": "Electricity",
  "amount": 18400,
  "is_recurring": true,
  "expense_date": "2026-12-05",
  "payment_mode": "UPI",
  "asset_id": null,
  "has_bill": false,
  "note": "Monthly bill",
  "created_at": "2026-12-05T08:00:00.000Z",
  "updated_at": "2026-12-05T08:00:00.000Z"
}
```

Format details:
- Return `DATE` columns as `YYYY-MM-DD` strings, not timestamps, following the `toIsoDate` approach in `patient.service.js`.
- Return `NUMERIC` money as numbers, not strings: convert with `Number()` in the service.

---

## 6. Docs and tooling

- Add the OpenAPI paths for both modules in `src/docs/paths/assets.js` and `src/docs/paths/expenses.js`, styled like `receptionists.js`, and register them wherever the other path files are registered. Use the tags `Assets` and `Expenses`.
- Add both route tables to `README.md`, in the same format as the existing tables, with the role column "Admin".
- Add an "Assets & Expenses" folder to the Postman collection in `postman/` with one request per endpoint.

---

## 7. Out of scope

- Bill photo upload: `has_bill` is only a flag for now.
- Automatic generation of recurring expenses.
- Any change to the mobile app. It will be wired to this API separately.
- Hard-deleting assets.

---

## 8. Done when

- `npm run migrate` runs twice in a row with no errors, and the three tables, constraints and indexes exist.
- `node -e "require('./src/routes')"` loads, and the server starts.
- Without a token, every new route returns **401**. With a Doctor, Receptionist or Patient token, it returns **403**.
- `POST /assets` with only `name` and `category` returns 201, with quantity 1, interval 90 and `next_maintenance_date` = today + 90.
- `POST /assets/:id/repairs` with `cost: 1800` returns the asset, repair and expense. `GET /expenses?asset_id=:id` lists that expense, and deleting it returns 409.
- If the expense insert is forced to fail (for example, by a temporarily invalid category), **no repair row** is left behind.
- `GET /assets?maintenance_due=true` returns only assets due within 7 days, and `stats.maintenance_due_this_week` matches.
- `GET /expenses` returns a `month_total` equal to the sum of this clinic month's expenses.
- Invalid values (an unknown category or status, a negative cost, a future date, `warranty_until` before `purchase_date`) return **422** with field errors in the standard error envelope.
- Swagger shows the `Assets` and `Expenses` tags, and the README and Postman collection are updated.
