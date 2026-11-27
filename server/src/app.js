// Builds the Express application. index.js starts it; tests build their own copy.

import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { errorHandler, notFound } from './errors.js';
import { originCheck } from './middleware/originCheck.js';
import { sessionMiddleware } from './session.js';
import { staffAuthRouter } from './auth/staffAuth.routes.js';
import { patientsRouter } from './patients/patients.routes.js';
import { visitsRouter } from './visits/visits.routes.js';
import { prescriptionsRouter } from './prescriptions/prescriptions.routes.js';
import { excuseSlipsRouter } from './excuseSlips/excuseSlips.routes.js';
import { patientAuthRouter } from './auth/patientAuth.routes.js';
import { portalRouter } from './portal/portal.routes.js';
import { dashboardRouter } from './dashboard/dashboard.routes.js';
import { staffRouter } from './staff/staff.routes.js';

// extraRoutes lets tests mount routes before the 404 handler. The app never uses it.
export function createApp({ extraRoutes } = {}) {
  const app = express();

  app.set('trust proxy', config.trustProxy);
  // Security headers; also removes "X-Powered-By: Express". The browser is told to
  // upgrade requests to HTTPS only when we actually serve HTTPS (tunnel, deployment).
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: config.cookieSecure ? [] : null },
      },
      strictTransportSecurity: config.cookieSecure,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(sessionMiddleware);
  app.use('/api', originCheck);

  // Reports only up or down. Never versions, hostnames or error text.
  app.get('/api/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ data: { status: 'ok' } });
    } catch {
      res.status(503).json({ data: { status: 'unavailable' } });
    }
  });

  app.use('/api/auth/staff', staffAuthRouter);
  app.use('/api/auth/patient', patientAuthRouter);
  app.use('/api/patient/me', portalRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/staff', staffRouter);
  app.use('/api/patients', patientsRouter);
  app.use('/api/visits', visitsRouter);
  app.use('/api', prescriptionsRouter);
  app.use('/api', excuseSlipsRouter);

  if (extraRoutes) extraRoutes(app);

  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
