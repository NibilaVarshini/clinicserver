'use strict';

const env = require('./config/env');
const db = require('./config/db');
const app = require('./app');
const mailService = require('./services/mail.service');

/* eslint-disable no-console */
const server = app.listen(env.port, () => {
  console.log(`PhysioClinic API listening on port ${env.port} (${env.nodeEnv})`);
  if (env.swaggerEnabled) console.log(`Swagger UI: http://localhost:${env.port}/api-docs`);
  db.checkConnection()
    .then(() => console.log('PostgreSQL connection OK'))
    .catch((err) => {
      console.error(`PostgreSQL connection failed: ${err.message}`);
      console.error(`  Hint: ${db.explainConnectionError(err)}`);
      console.error('  Run "npm run db:check" for a step-by-step diagnosis.');
    });
  mailService
    .verifyTransport()
    .then((configured) => {
      if (!configured) {
        console.warn('SMTP not configured (SMTP_HOST empty): emails are printed to the console, not sent.');
        return;
      }
      console.log(`SMTP connection OK (${env.smtp.host}:${env.smtp.port})`);
      if (mailService.isTestSmtp()) {
        console.warn('  Warning: Ethereal is a test-only SMTP service. Mail is NOT delivered to real inboxes.');
      }
    })
    .catch((err) => console.error(`SMTP connection failed (${env.smtp.host}:${env.smtp.port}): ${err.message}`));
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down...`);
  server.close(async () => {
    await db.close().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});
