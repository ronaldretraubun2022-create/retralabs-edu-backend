import type { FastifyInstance } from 'fastify';
import {
  createAcademicYearSchema,
  updateAcademicYearSchema,
} from '../../common/schemas/master.schemas.js';
import { assertActiveUniqueness, registerNestedCrud } from '../../common/utils/crud.js';

const beforeCreate = async (schoolId: string, data: any) => {
  if (data.isActive) await assertActiveUniqueness('academicYear', schoolId);
  return data;
};

const beforeUpdate = async (schoolId: string, id: string, data: any) => {
  if (data.isActive) await assertActiveUniqueness('academicYear', schoolId, id);
  return data;
};

export const academicYearRoutes = async (app: FastifyInstance) => {
  await registerNestedCrud(app, {
    plural: 'academic-years',
    delegate: 'academicYear',
    createSchema: createAcademicYearSchema,
    updateSchema: updateAcademicYearSchema,
    searchFields: ['name'],
    beforeCreate,
    beforeUpdate,
  });
};
