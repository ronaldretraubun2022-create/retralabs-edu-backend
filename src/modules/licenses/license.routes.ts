import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import { requireSystemRole } from '../auth/auth.guard.js';
import { adminLicenseController, publicLicenseController } from './license.controller.js';
import { requireLicenseTokenOrAuth } from './license.middleware.js';

const licenseRateLimit = {
  max: env.LICENSE_RATE_LIMIT_MAX,
  timeWindow: env.LICENSE_RATE_LIMIT_WINDOW_MS,
};

const activationRateLimit = {
  max: Math.min(env.LICENSE_RATE_LIMIT_MAX, env.LICENSE_MAX_ACTIVATION_ATTEMPTS),
  timeWindow: env.LICENSE_RATE_LIMIT_WINDOW_MS,
};

const adminGuard = requireSystemRole(['SUPER_ADMIN']);

export const licenseRoutes = async (app: FastifyInstance) => {
  app.post(
    '/licenses/activate',
    { config: { rateLimit: activationRateLimit } },
    publicLicenseController.activate,
  );
  app.post(
    '/licenses/validate',
    { config: { rateLimit: licenseRateLimit } },
    publicLicenseController.validate,
  );
  app.post(
    '/licenses/refresh',
    { config: { rateLimit: licenseRateLimit } },
    publicLicenseController.refresh,
  );
  app.post('/licenses/deactivate', publicLicenseController.deactivate);
  app.get(
    '/licenses/current',
    { preHandler: requireLicenseTokenOrAuth },
    publicLicenseController.current,
  );
  app.get(
    '/licenses/status',
    { preHandler: requireLicenseTokenOrAuth },
    publicLicenseController.status,
  );

  app.post('/admin/licenses', adminGuard, adminLicenseController.create);
  app.get('/admin/licenses', adminGuard, adminLicenseController.list);
  app.get('/admin/licenses/:id', adminGuard, adminLicenseController.get);
  app.patch('/admin/licenses/:id', adminGuard, adminLicenseController.update);
  app.post('/admin/licenses/:id/suspend', adminGuard, adminLicenseController.suspend);
  app.post('/admin/licenses/:id/reactivate', adminGuard, adminLicenseController.reactivate);
  app.post('/admin/licenses/:id/revoke', adminGuard, adminLicenseController.revoke);
  app.get('/admin/licenses/:id/activations', adminGuard, adminLicenseController.activations);
  app.get('/admin/licenses/:id/audit-logs', adminGuard, adminLicenseController.auditLogs);
};
