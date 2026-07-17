import { z } from 'zod';
const dateRangeFields = {
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
};

const validDateRange = <T extends { startDate?: Date; endDate?: Date }>(data: T) =>
  !data.startDate || !data.endDate || data.startDate <= data.endDate;

export const educationLevelSchema = z.enum(['SD', 'SMP', 'SMA', 'SMK']);
export const phaseSchema = z.enum(['A', 'B', 'C', 'D', 'E', 'F']);

const optionalText = z.string().trim().max(255).optional().nullable();
const email = z.string().trim().email().optional().nullable();

export const createSchoolSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(180),
  npsn: optionalText,
  educationLevel: educationLevelSchema,
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  address: z.string().trim().max(500).optional().nullable(),
  village: optionalText,
  district: optionalText,
  regency: optionalText,
  province: optionalText,
  postalCode: optionalText,
  phone: optionalText,
  email,
  logoUrl: optionalText,
  principalName: optionalText,
  principalEmployeeNumber: optionalText,
});

export const updateSchoolSchema = createSchoolSchema.partial();

export const createTeacherSchema = z.object({
  employeeNumber: optionalText,
  nationalTeacherNumber: optionalText,
  name: z.string().trim().min(2).max(180),
  email,
  phone: optionalText,
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional().nullable(),
  employmentStatus: z
    .enum(['CIVIL_SERVANT', 'PPPK', 'PERMANENT', 'CONTRACT', 'HONORARY'])
    .optional()
    .nullable(),
  teacherType: z.enum(['CLASS_TEACHER', 'SUBJECT_TEACHER', 'COUNSELOR', 'VOCATIONAL_TEACHER']),
  isActive: z.boolean().default(true),
});

export const updateTeacherSchema = createTeacherSchema.partial();

export const createSubjectSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(180),
  educationLevel: educationLevelSchema,
  category: z.enum(['REQUIRED', 'ELECTIVE', 'LOCAL_CONTENT', 'VOCATIONAL', 'PROJECT']),
  phase: phaseSchema.optional().nullable(),
  isLocalContent: z.boolean().default(false),
  isElective: z.boolean().default(false),
  isVocational: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const updateSubjectSchema = createSubjectSchema.partial();

export const createClassroomSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(180),
  grade: z.string().trim().min(1).max(20),
  phase: phaseSchema,
  educationLevel: educationLevelSchema,
  homeroomTeacherId: z.string().uuid().optional().nullable(),
  expertiseField: optionalText,
  expertiseProgram: optionalText,
  expertiseConcentration: optionalText,
  isActive: z.boolean().default(true),
});

export const updateClassroomSchema = createClassroomSchema.partial();

export const createAcademicYearSchema = z
  .object({
    name: z.string().trim().min(4).max(40),
    isActive: z.boolean().default(false),
    ...dateRangeFields,
  })
  .refine(validDateRange, {
    path: ['endDate'],
    message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.',
  });

export const updateAcademicYearSchema = z
  .object({
    name: z.string().trim().min(4).max(40).optional(),
    isActive: z.boolean().optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .refine(validDateRange, {
    path: ['endDate'],
    message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.',
  });

export const createSemesterSchema = z
  .object({
    academicYearId: z.string().uuid(),
    type: z.enum(['ODD', 'EVEN']),
    isActive: z.boolean().default(false),
    ...dateRangeFields,
  })
  .refine(validDateRange, {
    path: ['endDate'],
    message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.',
  });

export const updateSemesterSchema = z
  .object({
    academicYearId: z.string().uuid().optional(),
    type: z.enum(['ODD', 'EVEN']).optional(),
    isActive: z.boolean().optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .refine(validDateRange, {
    path: ['endDate'],
    message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.',
  });
