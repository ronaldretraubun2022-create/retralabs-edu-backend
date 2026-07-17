import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

export const prisma = new PrismaClient({
  log:
    env.NODE_ENV === 'development'
      ? [
          { level: 'query', emit: 'event' },
          { level: 'error', emit: 'stdout' },
          { level: 'warn', emit: 'stdout' },
        ]
      : [{ level: 'error', emit: 'stdout' }],
});

if (env.NODE_ENV === 'development') {
  prisma.$on('query', (event) => {
    if (event.duration > 150) {
      console.info({ query: event.query, duration: event.duration }, 'Slow database query');
    }
  });
}
