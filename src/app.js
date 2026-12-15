'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const env = require('./config/env');
const db = require('./config/db');
const apiRoutes = require('./routes');
const AppError = require('./utils/app-error');
const { sendSuccess, sendError } = require('./utils/response.util');
const { notFound, errorHandler } = require('./middlewares/error.middleware');

const app = express();

app.set('trust proxy', env.trustProxy);
app.disable('x-powered-by');

app.use(helmet());
app.use(
  cors({
    // Native mobile apps send no Origin header and are unaffected by CORS.
    // Browsers are allowed only from CORS_ORIGINS (all origins in development if unset).
    origin: env.corsOrigins.length ? env.corsOrigins : !env.isProduction,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  })
);

// FORCE_HTTPS=true rejects plain-HTTP API calls. Behind a TLS-terminating
// proxy also set TRUST_PROXY so req.secure reflects X-Forwarded-Proto.
if (env.forceHttps) {
  app.use((req, res, next) => {
    if (req.secure || req.path === '/health') return next();
    return next(AppError.forbidden('HTTPS is required'));
  });
}

app.use(express.json({ limit: '100kb' }));

app.get('/health', async (req, res) => {
  try {
    await db.checkConnection();
    return sendSuccess(res, { message: 'OK', data: { status: 'up', database: 'up' } });
  } catch {
    return sendError(res, { statusCode: 503, message: 'Database unavailable', errors: [] });
  }
});

if (env.swaggerEnabled) {
  // eslint-disable-next-line global-require
  app.use('/api-docs', require('./docs/swagger'));
}

app.use('/api/v1', apiRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
