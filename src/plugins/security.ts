import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';

export const registerSecurityPlugins = async (app: FastifyInstance) => {
  await app.register(helmet);
  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin || env.CORS_ORIGINS.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin tidak diizinkan oleh CORS.'), false);
    },
  });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });
};
