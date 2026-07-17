import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { success } from '../../common/utils/response.js';

export const healthRoutes = async (app: FastifyInstance) => {
  app.get('/health', async () =>
    success({
      name: env.APP_NAME,
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    }),
  );

  app.get('/health/database', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return success({ status: 'ok' });
  });
};
