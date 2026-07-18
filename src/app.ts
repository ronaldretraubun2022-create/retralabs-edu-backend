import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { randomUUID } from 'node:crypto';
import { env } from './config/env.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerSecurityPlugins } from './plugins/security.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { userRoutes } from './modules/users/users.routes.js';
import { membershipRoutes } from './modules/memberships/memberships.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { schoolRoutes } from './modules/schools/schools.routes.js';
import { teacherRoutes } from './modules/teachers/teachers.routes.js';
import { subjectRoutes } from './modules/subjects/subjects.routes.js';
import { classroomRoutes } from './modules/classrooms/classrooms.routes.js';
import { academicYearRoutes } from './modules/academic-years/academic-years.routes.js';
import { semesterRoutes } from './modules/semesters/semesters.routes.js';
import { documentRoutes } from './modules/documents/documents.routes.js';
import { billingRoutes } from './modules/billing/billing.routes.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { notificationRoutes } from './modules/notifications/notifications.routes.js';
import { bootstrapRoutes } from './modules/bootstrap/bootstrap.routes.js';
import { licenseRoutes } from './modules/licenses/license.routes.js';

const requestIdPattern = /^[A-Za-z0-9._:-]{8,128}$/;

const incomingRequestId = (request: { headers: Record<string, string | string[] | undefined> }) => {
  const header = request.headers['x-request-id'];
  const value = Array.isArray(header) ? header[0] : header;
  return value && requestIdPattern.test(value) ? value : randomUUID();
};

export const buildApp = async () => {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers.set-cookie',
        'req.headers.x-api-key',
        'req.headers.x-payment-signature',
        'req.body.password',
        'req.body.currentPassword',
        'req.body.newPassword',
        'req.body.refreshToken',
        'req.body.token',
        'req.body.licenseKey',
        'req.body.signedLicenseToken',
        'req.body.deviceId',
        'req.body.contentBase64',
      ],
    },
    bodyLimit: Math.ceil(env.FILE_MAX_SIZE_MB * 1024 * 1024 * 1.4),
    genReqId: incomingRequestId,
  });

  registerErrorHandler(app);
  await app.register(cookie);
  await registerSecurityPlugins(app);
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  await app.register(
    async (api) => {
      await api.register(healthRoutes);
      await api.register(bootstrapRoutes);
      await api.register(authRoutes);
      await api.register(userRoutes);
      await api.register(membershipRoutes);
      await api.register(schoolRoutes);
      await api.register(teacherRoutes);
      await api.register(subjectRoutes);
      await api.register(classroomRoutes);
      await api.register(academicYearRoutes);
      await api.register(semesterRoutes);
      await api.register(documentRoutes);
      await api.register(billingRoutes);
      await api.register(aiRoutes);
      await api.register(notificationRoutes);
      await api.register(licenseRoutes);
    },
    { prefix: env.API_PREFIX },
  );

  return app;
};
