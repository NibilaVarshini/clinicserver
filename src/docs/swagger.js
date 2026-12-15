'use strict';

const { Router } = require('express');
const helmet = require('helmet');
const swaggerUi = require('swagger-ui-express');
const spec = require('./openapi');

const uiOptions = {
  customSiteTitle: 'PhysioClinic API Docs',
  swaggerOptions: {
    persistAuthorization: true,
    displayRequestDuration: true,
    // Don't call the external validator badge (blocked by CSP anyway).
    validatorUrl: null,
  },
};

const router = Router();

// Helmet's default CSP adds upgrade-insecure-requests, which makes the UI's
// assets load over https and breaks the page on plain HTTP (e.g. a LAN IP
// used while testing the mobile app). Drop only that directive here.
router.use(helmet.contentSecurityPolicy({ directives: { 'upgrade-insecure-requests': null } }));

// Raw spec for Postman import / client code generation.
router.get('/openapi.json', (req, res) => res.json(spec));

// Asset URLs in the UI page are relative, so /api-docs must become /api-docs/.
router.get('/', (req, res, next) => {
  const [pathname, query] = req.originalUrl.split('?');
  if (pathname.endsWith('/')) return next();
  return res.redirect(301, `${pathname}/${query ? `?${query}` : ''}`);
});

router.use(swaggerUi.serveFiles(spec, uiOptions));
router.get('/', swaggerUi.setup(spec, uiOptions));

module.exports = router;
