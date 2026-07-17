import type { FastifyInstance } from 'fastify';
import { validationError } from '../../common/errors/app-error.js';
import { createSubjectSchema, updateSubjectSchema } from '../../common/schemas/master.schemas.js';
import { ensureSchool, registerNestedCrud } from '../../common/utils/crud.js';

const validateSubject = async (schoolId: string, data: any) => {
  const school = await ensureSchool(schoolId);
  const educationLevel = data.educationLevel ?? school.educationLevel;
  if (educationLevel !== school.educationLevel) {
    throw validationError('Jenjang mata pelajaran harus sama dengan jenjang sekolah.');
  }
  return { ...data, educationLevel };
};

export const subjectRoutes = async (app: FastifyInstance) => {
  await registerNestedCrud(app, {
    plural: 'subjects',
    delegate: 'subject',
    createSchema: createSubjectSchema,
    updateSchema: updateSubjectSchema,
    searchFields: ['code', 'name'],
    beforeCreate: validateSubject,
    beforeUpdate: validateSubject,
  });
};
