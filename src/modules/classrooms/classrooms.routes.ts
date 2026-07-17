import type { FastifyInstance } from 'fastify';
import { assertValidGradePhase } from '../../common/constants/education.js';
import { validationError } from '../../common/errors/app-error.js';
import { createClassroomSchema, updateClassroomSchema } from '../../common/schemas/master.schemas.js';
import { ensureSchool, registerNestedCrud } from '../../common/utils/crud.js';
import { prisma } from '../../database/prisma.js';

const validateClassroom = async (schoolId: string, data: any) => {
  const school = await ensureSchool(schoolId);
  const educationLevel = data.educationLevel ?? school.educationLevel;
  if (educationLevel !== school.educationLevel) {
    throw validationError('Jenjang kelas harus sama dengan jenjang sekolah.');
  }
  if (data.grade && data.phase) {
    assertValidGradePhase(educationLevel, data.grade, data.phase);
  }
  if (data.homeroomTeacherId) {
    const teacher = await prisma.teacher.findFirst({
      where: { id: data.homeroomTeacherId, schoolId, deletedAt: null },
    });
    if (!teacher) throw validationError('Wali kelas harus berasal dari sekolah yang sama.');
  }
  if (educationLevel !== 'SMK') {
    return {
      ...data,
      educationLevel,
      expertiseField: null,
      expertiseProgram: null,
      expertiseConcentration: null,
    };
  }
  return { ...data, educationLevel };
};

export const classroomRoutes = async (app: FastifyInstance) => {
  await registerNestedCrud(app, {
    plural: 'classrooms',
    delegate: 'classroom',
    createSchema: createClassroomSchema,
    updateSchema: updateClassroomSchema,
    searchFields: ['code', 'name', 'grade'],
    beforeCreate: validateClassroom,
    beforeUpdate: validateClassroom,
  });
};
