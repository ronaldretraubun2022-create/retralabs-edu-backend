import type { FastifyInstance } from 'fastify';
import { createTeacherSchema, updateTeacherSchema } from '../../common/schemas/master.schemas.js';
import { registerNestedCrud } from '../../common/utils/crud.js';

export const teacherRoutes = async (app: FastifyInstance) => {
  await registerNestedCrud(app, {
    plural: 'teachers',
    delegate: 'teacher',
    createSchema: createTeacherSchema,
    updateSchema: updateTeacherSchema,
    searchFields: ['name', 'employeeNumber', 'nationalTeacherNumber', 'email'],
  });
};
