import type { FastifyInstance } from 'fastify';
import { createSchoolSchema, updateSchoolSchema } from '../../common/schemas/master.schemas.js';
import { registerSchoolCrud } from '../../common/utils/crud.js';

export const schoolRoutes = async (app: FastifyInstance) => {
  await registerSchoolCrud(app, createSchoolSchema, updateSchoolSchema);
};
