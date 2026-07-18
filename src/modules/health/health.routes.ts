import type { FastifyInstance } from 'fastify';
import { access, mkdir } from 'node:fs/promises';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { success } from '../../common/utils/response.js';
import { backendVersion } from '../../common/version.js';
import { aiProvider } from '../ai/providers.js';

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

  app.get('/ready', async (request, reply) => {
    const checks = {
      app: { status: 'ok' },
      database: { status: 'ok' },
      storage: { status: 'ok' },
      aiProvider: { status: 'ok', provider: env.AI_PROVIDER },
    };

    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      checks.database.status = 'error';
    }

    try {
      await mkdir(env.FILE_STORAGE_PATH, { recursive: true });
      await access(env.FILE_STORAGE_PATH);
    } catch {
      checks.storage.status = 'error';
    }

    try {
      const health = await aiProvider.healthCheck();
      checks.aiProvider = {
        status: health.ok ? 'ok' : 'error',
        provider: health.provider.toLowerCase() as typeof env.AI_PROVIDER,
      };
    } catch {
      checks.aiProvider.status = 'error';
    }

    const ready = Object.values(checks).every((check) => check.status === 'ok');
    return reply.status(ready ? 200 : 503).send(
      success({
        status: ready ? 'ready' : 'not_ready',
        version: backendVersion,
        requestId: request.id,
        checks,
      }),
    );
  });
};
