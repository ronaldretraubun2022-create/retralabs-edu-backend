import Fastify from 'fastify';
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

export const buildApp = async () => {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    bodyLimit: Math.ceil(env.FILE_MAX_SIZE_MB * 1024 * 1024 * 1.4),
    genReqId: () => randomUUID(),
  });

  registerErrorHandler(app);
  await registerSecurityPlugins(app);

  await app.register(
    async (api) => {
      await api.register(healthRoutes);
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
    },
    { prefix: env.API_PREFIX },
  );

  return app;
};
