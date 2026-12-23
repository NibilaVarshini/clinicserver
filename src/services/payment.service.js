'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const auditService = require('./audit.service');
const settingsService = require('./settings.service');
const userService = require('./user.service');
const { ROLES } = require('../config/roles');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow } = require('../utils/date-time.util');
const { NO_GST_ITEM_TYPES } = require('../config/billing');
const { getActiveMedicines } = require('./medicine.service');

const PAYMENT_COLUMNS = `
  p.payment_id, p.bill_no, p.patient_id, p.patient_name, p.patient_code, p.patient_phone, p.patient_details,
  p.doctor_id, p.doctor_name, p.visit_type, p.charge_type, p.fee, p.gst_rate, p.cgst, p.sgst, p.gst, p.total,
  p.mode, p.reference, p.upi_mobile, p.note, p.charge_id, p.appointment_id, p.source, p.clinic_snapshot, p.collected_on,
  p.collected_by, cu.full_name AS collected_by_name, p.collected_at`;

const PAYMENT_FROM = 'FROM payments p LEFT JOIN users cu ON cu.user_id = p.collected_by';

const MONEY_FIELDS = ['fee', 'gst_rate', 'cgst', 'sgst', 'gst', 'total'];

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const blankToNull = (v) => (v === '' ? null : v);

/** NUMERIC -> number. */
function toPayment(row) {
  const out = { ...row };
  MONEY_FIELDS.forEach((f) => {
    out[f] = Number(row[f]);
  });
  return out;
}

function buildFilters(query) {
  const { date, from_date, to_date, mode, patient_id, source, search } = query;
  const q = conditionBuilder();
  if (date) q.add('p.collected_on = ?', date);
  if (from_date) q.add('p.collected_on >= ?', from_date);
  if (to_date) q.add('p.collected_on <= ?', to_date);
  if (mode) q.add('p.mode = ?', mode);
  if (patient_id) q.add('p.patient_id = ?', patient_id);
  if (source) q.add('p.source = ?', source);
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(p.patient_name ILIKE ? OR p.patient_code ILIKE ? OR p.bill_no ILIKE ?)', term, term, term);
  }
  return q;
}

/** Newest first, with UPI / cash totals over the same filters (not just the page). */
async function listPayments(query) {
  const { page, limit } = query;
  const q = buildFilters(query);

  const totalsResult = await db.query(
    `SELECT COUNT(*)::int AS count,
            COALESCE(SUM(p.total) FILTER (WHERE p.mode = 'UPI'), 0) AS upi,
            COALESCE(SUM(p.total) FILTER (WHERE p.mode = 'Cash'), 0) AS cash,
            COALESCE(SUM(p.total), 0) AS total
       FROM payments p ${q.where()}`,
    q.params
  );
  const { rows } = await db.query(
    `SELECT ${PAYMENT_COLUMNS},
            (SELECT COUNT(*)::int FROM print_jobs j WHERE j.payment_id = p.payment_id) AS print_count,
            (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r WHERE r.payment_id = p.payment_id) AS refunded_total
       ${PAYMENT_FROM} ${q.where()}
      ORDER BY p.collected_at DESC, p.payment_id DESC
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  const t = totalsResult.rows[0];
  return {
    payments: rows.map((r) => ({ ...toPayment(r), refunded_total: Number(r.refunded_total) })),
    totals: { upi: Number(t.upi), cash: Number(t.cash), total: Number(t.total), count: t.count },
    pagination: buildPagination(page, limit, t.count),
  };
}

async function listPrints(client, paymentId) {
  const { rows } = await client.query(
    `SELECT j.print_job_id, j.copy_no, j.reprint, j.printed_at, u.full_name AS printed_by_name
       FROM print_jobs j LEFT JOIN users u ON u.user_id = j.printed_by
      WHERE j.payment_id = $1
      ORDER BY j.copy_no DESC`,
    [paymentId]
  );
  return rows;
}

/** Bill lines in entry order; empty for bills made before itemised billing. */
async function listItems(client, paymentId) {
  const { rows } = await client.query(
    `SELECT item_id, line_no, item_type, description, medicine_id, quantity, unit_price, amount, gst_applicable
       FROM payment_items WHERE payment_id = $1
      ORDER BY line_no`,
    [paymentId]
  );
  return rows.map((r) => ({
    ...r,
    quantity: Number(r.quantity),
    unit_price: Number(r.unit_price),
    amount: Number(r.amount),
  }));
}

/** One payment with its bill lines, bill copies and how much of it was refunded. */
async function getPayment(paymentId, client = db) {
  const { rows } = await client.query(`SELECT ${PAYMENT_COLUMNS} ${PAYMENT_FROM} WHERE p.payment_id = $1`, [paymentId]);
  if (!rows[0]) throw AppError.notFound('Payment not found');
  const refunded = await client.query('SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE payment_id = $1', [
    paymentId,
  ]);
  return {
    ...toPayment(rows[0]),
    refunded_total: Number(refunded.rows[0].total),
    items: await listItems(client, paymentId),
    prints: await listPrints(client, paymentId),
  };
}

/** Next BILL-YYYYMMDD-NNN for the clinic day. Call inside the transaction that inserts the payment. */
async function nextBillNo(client, date) {
  const prefix = `BILL-${date.replace(/-/g, '')}-`;
  // Serializes bill numbering per day, so two desks never get the same number.
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [prefix]);
  // $2 must be an integer. An untyped bound value makes PostgreSQL treat
  // SUBSTRING(... FROM $2) as a regex, which returns NULL, so the next bill
  // falls back to 001 and collides with the bill that already exists.
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(SUBSTRING(bill_no FROM $2::int)::int), 0) AS last
       FROM payments
      WHERE bill_no LIKE $1
        AND SUBSTRING(bill_no FROM $2::int) ~ '^[0-9]+$'`,
    [`${prefix}%`, prefix.length + 1]
  );
  let next = Number(rows[0].last) + 1;
  for (;;) {
    const billNo = `${prefix}${String(next).padStart(3, '0')}`;
    const taken = await client.query('SELECT 1 FROM payments WHERE bill_no = $1', [billNo]);
    if (!taken.rows[0]) return billNo;
    next += 1;
  }
}

const invalid = (field, message) => AppError.validation([{ field, message, location: 'body' }]);

/**
 * Bill lines with server-computed amounts. A catalogue medicine takes its
 * name from the catalogue; the price is whatever the desk entered.
 */
async function buildItems(client, items) {
  const medicines = await getActiveMedicines(client, items);
  return items.map((item, i) => {
    const quantity = round2(item.quantity ?? 1);
    const unitPrice = round2(item.unit_price);
    return {
      line_no: i + 1,
      item_type: item.item_type,
      description: item.medicine_id ? medicines.get(item.medicine_id).medicine_name : item.description,
      medicine_id: item.medicine_id || null,
      quantity,
      unit_price: unitPrice,
      amount: round2(quantity * unitPrice),
      gst_applicable: !NO_GST_ITEM_TYPES.includes(item.item_type),
    };
  });
}

/** One description for the payments list: the first line, plus how many more. */
function chargeTypeOf(items) {
  const [first, ...rest] = items;
  const label = first.item_type === 'medicine' ? 'Medicines' : first.description;
  const medicineCount = items.filter((it) => it.item_type === 'medicine').length;
  if (!rest.length) return label;
  if (first.item_type !== 'medicine' && medicineCount === rest.length) {
    return `${label} + ${medicineCount} medicine${medicineCount === 1 ? '' : 's'}`.slice(0, 100);
  }
  return `${label} + ${rest.length} more`.slice(0, 100);
}

/**
 * Records a payment. With a patient_id the patient's name, code and phone
 * are copied from their profile; with a charge_id the pending request is
 * marked Paid in the same transaction. GST comes from the clinic settings.
 * A charge can be collected with `items` (the desk's edited fee plus the
 * prescribed medicines) instead of its requested amount.
 * With `items` the bill is itemised: fee is the sum of the lines and GST is
 * charged only on lines other than medicines.
 * @param {{ user_id: number, active_role: string }} user
 */
async function createPayment(user, body) {
  const source = user.active_role === ROLES.ADMIN ? 'admin' : 'reception';
  const today = clinicNow().date;

  return db.withTransaction(async (client) => {
    const template = await settingsService.getPrintTemplate(client);

    let charge = null;
    if (body.charge_id) {
      const { rows } = await client.query(
        'SELECT charge_id, patient_id, doctor_id, treatment, amount, status FROM patient_charges WHERE charge_id = $1 FOR UPDATE',
        [body.charge_id]
      );
      charge = rows[0];
      if (!charge) throw invalid('charge_id', 'Payment request not found');
      if (charge.status !== 'Pending') throw AppError.conflict(`This payment request is already ${charge.status.toLowerCase()}`);
      if (body.patient_id && String(body.patient_id) !== String(charge.patient_id)) {
        throw invalid('charge_id', 'This payment request belongs to another patient');
      }
    }

    const patientId = body.patient_id || charge?.patient_id || null;
    let patient = { name: body.patient_name, code: null, phone: null };
    if (patientId) {
      const { rows } = await client.query(
        `SELECT u.full_name, p.patient_code, u.phone
           FROM patient_profiles p JOIN users u ON u.user_id = p.user_id WHERE p.patient_id = $1`,
        [patientId]
      );
      if (!rows[0]) throw invalid('patient_id', 'Patient not found');
      patient = { name: rows[0].full_name, code: rows[0].patient_code, phone: rows[0].phone };
    }

    const doctorId = body.doctor_id ?? charge?.doctor_id ?? null;
    let doctorName = null;
    if (doctorId) {
      const { rows } = await client.query(
        'SELECT u.full_name FROM doctor_profiles d JOIN users u ON u.user_id = d.user_id WHERE d.doctor_id = $1',
        [doctorId]
      );
      if (!rows[0]) throw invalid('doctor_id', 'Doctor not found');
      doctorName = rows[0].full_name;
    }

    if (body.appointment_id) {
      const { rows } = await client.query('SELECT patient_id FROM appointments WHERE appointment_id = $1', [
        body.appointment_id,
      ]);
      if (!rows[0]) throw invalid('appointment_id', 'Appointment not found');
      if (patientId && String(rows[0].patient_id) !== String(patientId)) {
        throw invalid('appointment_id', 'This appointment belongs to another patient');
      }
    }

    // Itemised bill: GST only on the lines that carry it (not medicines).
    const items = body.items ? await buildItems(client, body.items) : null;
    const fee = items ? round2(items.reduce((sum, it) => sum + it.amount, 0)) : round2(body.fee ?? Number(charge.amount));
    const taxable = items
      ? round2(items.filter((it) => it.gst_applicable).reduce((sum, it) => sum + it.amount, 0))
      : fee;
    const applyGst = body.apply_gst ?? source === 'reception';
    const gstRate = applyGst ? template.gst_rate : 0;
    const gst = round2(taxable * gstRate);
    const cgst = round2(gst / 2);
    const sgst = round2(gst - cgst);
    const total = round2(fee + gst);
    if (!(total > 0)) throw invalid(items ? 'items' : 'fee', 'The amount to collect must be greater than 0');

    const billNo = await nextBillNo(client, today);
    const { updated_at: _updatedAt, ...snapshot } = template;

    const { rows } = await client.query(
      `INSERT INTO payments
         (bill_no, patient_id, patient_name, patient_code, patient_phone, patient_details, doctor_id, doctor_name,
          visit_type, charge_type, fee, gst_rate, cgst, sgst, gst, total, mode, reference, upi_mobile, note,
          charge_id, source, clinic_snapshot, collected_on, collected_by, appointment_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
               $21, $22, $23, $24, $25, $26)
       RETURNING payment_id`,
      [
        billNo,
        patientId,
        patient.name,
        patient.code,
        patient.phone,
        JSON.stringify(body.patient_details || {}),
        doctorId,
        doctorName,
        body.visit_type || (charge ? 'treatment' : 'other'),
        blankToNull(body.charge_type ?? null) || (items ? chargeTypeOf(items) : null) || (charge ? charge.treatment : null),
        fee,
        gstRate,
        cgst,
        sgst,
        gst,
        total,
        body.mode,
        blankToNull(body.reference ?? null),
        blankToNull(body.upi_mobile ?? null),
        blankToNull(body.note ?? null),
        charge?.charge_id || null,
        source,
        JSON.stringify(snapshot),
        today,
        user.user_id,
        body.appointment_id || null,
      ]
    );
    const paymentId = rows[0].payment_id;

    if (items) {
      for (const it of items) {
        await client.query(
          `INSERT INTO payment_items
             (payment_id, line_no, item_type, description, medicine_id, quantity, unit_price, amount, gst_applicable)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            paymentId,
            it.line_no,
            it.item_type,
            it.description,
            it.medicine_id,
            it.quantity,
            it.unit_price,
            it.amount,
            it.gst_applicable,
          ]
        );
      }
    }

    if (charge) {
      await client.query(
        `UPDATE patient_charges SET status = 'Paid', payment_id = $1, paid_at = NOW(), updated_at = NOW()
          WHERE charge_id = $2`,
        [paymentId, charge.charge_id]
      );
    }

    await auditService.log(
      {
        type: 'payment',
        label: `Collected ${body.mode} ₹${total} · ${patient.name} (${billNo})`,
        entityType: 'payment',
        entityId: paymentId,
        userId: user.user_id,
      },
      client
    );
    return getPayment(paymentId, client);
  });
}

/** Logs one printed copy of a bill. Copy 2 onwards is a reprint unless `reprint` says otherwise. */
async function addPrint(userId, paymentId, body = {}) {
  return db.withTransaction(async (client) => {
    const { rows } = await client.query('SELECT bill_no FROM payments WHERE payment_id = $1 FOR UPDATE', [paymentId]);
    if (!rows[0]) throw AppError.notFound('Payment not found');
    const count = await client.query('SELECT COUNT(*)::int AS n FROM print_jobs WHERE payment_id = $1', [paymentId]);
    const copyNo = count.rows[0].n + 1;
    const reprint = body.reprint ?? copyNo > 1;
    const inserted = await client.query(
      `INSERT INTO print_jobs (document_type, entity_label, payment_id, copy_no, reprint, printed_by)
       VALUES ('invoice', $1, $2, $3, $4, $5)
       RETURNING print_job_id`,
      [rows[0].bill_no, paymentId, copyNo, reprint, userId]
    );
    await auditService.log(
      {
        type: 'print',
        label: `Printed bill ${rows[0].bill_no} (copy ${copyNo}${reprint ? ', reprint' : ''})`,
        entityType: 'payment',
        entityId: paymentId,
        userId,
      },
      client
    );
    const prints = await listPrints(client, paymentId);
    return { print: prints.find((p) => p.print_job_id === inserted.rows[0].print_job_id), prints };
  });
}

module.exports = { listPayments, getPayment, createPayment, addPrint, toPayment };
