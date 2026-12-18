'use strict';

const { Router } = require('express');
const authRoutes = require('./auth.routes');
const adminRoutes = require('./admin.routes');
const patientRoutes = require('./patient.routes');
const doctorRoutes = require('./doctor.routes');
const holidayRoutes = require('./holiday.routes');
const appointmentRoutes = require('./appointment.routes');
const consultationRoutes = require('./consultation.routes');
const prescriptionRoutes = require('./prescription.routes');
const medicineRoutes = require('./medicine.routes');
const receptionistRoutes = require('./receptionist.routes');
const nurseRoutes = require('./nurse.routes');
const assetRoutes = require('./asset.routes');
const expenseRoutes = require('./expense.routes');

const router = Router();

router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);
router.use('/patients', patientRoutes);
router.use('/doctors', doctorRoutes);
router.use('/clinic-holidays', holidayRoutes);
router.use('/appointments', appointmentRoutes);
router.use('/consultations', consultationRoutes);
router.use('/prescriptions', prescriptionRoutes);
router.use('/medicines', medicineRoutes);
router.use('/receptionists', receptionistRoutes);
router.use('/nurses', nurseRoutes);
router.use('/assets', assetRoutes);
router.use('/expenses', expenseRoutes);

module.exports = router;
