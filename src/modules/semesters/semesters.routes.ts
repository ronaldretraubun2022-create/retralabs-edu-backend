import type { FastifyInstance } from 'fastify';
import { validationError } from '../../common/errors/app-error.js';
import { createSemesterSchema, updateSemesterSchema } from '../../common/schemas/master.schemas.js';
import { assertActiveUniqueness, registerNestedCrud } from '../../common/utils/crud.js';
import { prisma } from '../../database/prisma.js';

const validateSemester = async (schoolId: string, data: any, id?: string) => {
  if (data.academicYearId) {
    const academicYear = await prisma.academicYear.findFirst({
      where: { id: data.academicYearId, schoolId, deletedAt: null },
    });
    if (!academicYear) throw validationError('Tahun ajaran harus berasal dari sekolah yang sama.');
  }
  if (data.isActive) await assertActiveUniqueness('semester', schoolId, id);
  return data;
};

export const semesterRoutes = async (app: FastifyInstance) => {
  await registerNestedCrud(app, {
    plural: 'semesters',
    delegate: 'semester',
    createSchema: createSemesterSchema,
    updateSchema: updateSemesterSchema,
    searchFields: ['type'],
    beforeCreate: (schoolId, data) => validateSemester(schoolId, data),
    beforeUpdate: (schoolId, id, data) => validateSemester(schoolId, data, id),
  });
};
