'use strict';

const nodemailer = require('nodemailer');
const { waitUntil } = require('@vercel/functions');
const env = require('../config/env');

let transporter = null;
if (env.smtp.enabled) {
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
  });
}

/**
 * Sends an email through SMTP when configured. Without SMTP the message is
 * printed to the console in non-production environments only; in production
 * nothing sensitive is logged.
 */
async function sendMail({ to, subject, text }) {
  if (transporter) {
    const info = await transporter.sendMail({ from: env.smtp.from, to, subject, text });
    /* eslint-disable no-console */
    if (!env.isProduction) {
      console.info(
        `Email "${subject}" accepted: [${(info.accepted || []).join(', ')}] rejected: [${(info.rejected || []).join(', ')}]`
      );
      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) console.info(`  Preview (test inbox, not delivered): ${previewUrl}`);
    }
    /* eslint-enable no-console */
    return;
  }

  /* eslint-disable no-console */
  if (!env.isProduction) {
    console.info(
      `\n----- [DEV MAIL] SMTP not configured, printing instead -----\nTo: ${to}\nSubject: ${subject}\n\n${text}\n-----------------------------------------------------------\n`
    );
  } else {
    console.warn(`SMTP is not configured; email "${subject}" was not sent.`);
  }
  /* eslint-enable no-console */
}

/**
 * Fire-and-forget wrapper so slow/failed delivery never blocks a response.
 * waitUntil keeps a Vercel function alive until the mail is sent; elsewhere it does nothing.
 */
function sendInBackground(message) {
  waitUntil(
    sendMail(message).catch((err) => {
      // eslint-disable-next-line no-console
      console.error(`Failed to send email "${message.subject}":`, err.message);
    })
  );
}

function sendPasswordResetOtp({ to, fullName, otp }) {
  sendInBackground({
    to,
    subject: 'PhysioClinic password reset code',
    text:
      `Hello ${fullName},\n\n` +
      `Your password reset code is: ${otp}\n\n` +
      `It expires in ${env.otp.expiresMinutes} minutes. If you did not request this, you can ignore this email.\n\n` +
      'PhysioClinic',
  });
}

function sendAccountCredentials({ to, fullName, role, temporaryPassword }) {
  sendInBackground({
    to,
    subject: `Your PhysioClinic ${role} account`,
    text:
      `Hello ${fullName},\n\n` +
      `An administrator has created a ${role} account for you.\n\n` +
      `Login email: ${to}\nTemporary password: ${temporaryPassword}\n\n` +
      'You will be asked to change this password after your first login.\n\n' +
      'PhysioClinic',
  });
}

/** True when SMTP points at Ethereal, a test service that never delivers mail. */
function isTestSmtp() {
  return /(^|\.)ethereal\.email$/i.test(env.smtp.host || '');
}

/** Checks the SMTP connection and login. Resolves false when SMTP is not configured. */
async function verifyTransport() {
  if (!transporter) return false;
  await transporter.verify();
  return true;
}

module.exports = { sendMail, sendPasswordResetOtp, sendAccountCredentials, verifyTransport, isTestSmtp };
