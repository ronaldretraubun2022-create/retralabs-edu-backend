import { buildApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './database/prisma.js';

const app = await buildApp();

const shutdown = async () => {
  app.log.info('Menutup RetraLabs Edu API...');
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
} catch (error) {
  app.log.error(error);
  await prisma.$disconnect();
  process.exit(1);
}
