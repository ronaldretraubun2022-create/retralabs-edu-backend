import { z } from 'zod';
import { listQuerySchema } from './common.schemas.js';
import { educationLevelSchema, phaseSchema } from './master.schemas.js';

export const documentTypeSchema = z.enum([
  'CP',
  'ACP',
  'TP',
  'ATP',
  'PROTA',
  'PROSEM',
  'RPP',
  'MODUL',
  'KKTP',
  'ASESMEN',
  'JURNAL_MENGAJAR',
  'DAFTAR_HADIR',
  'REMEDIAL',
  'PENGAYAAN',
  'ANALISIS_MINGGU_EFEKTIF',
  'JADWAL_MENGAJAR',
  'CATATAN_PERKEMBANGAN',
]);

export const documentStatusSchema = z.enum(['DRAFT', 'REVIEW', 'REVISION', 'APPROVED', 'ARCHIVED']);

export const documentRelationTypeSchema = z.enum([
  'DERIVED_FROM',
  'REFERENCES',
  'CONTAINS',
  'ASSESSES',
  'SCHEDULES',
]);

const optionalUuid = z.string().uuid().optional().nullable();
const contentSchema = z.record(z.unknown()).default({});

export const documentListQuerySchema = listQuerySchema.extend({
  documentType: documentTypeSchema.optional(),
  status: documentStatusSchema.optional(),
  teacherId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  classroomId: z.string().uuid().optional(),
  phase: phaseSchema.optional(),
  academicYearId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  educationLevel: educationLevelSchema.optional(),
});

export const createDocumentSchema = z.object({
  teacherId: optionalUuid,
  subjectId: z.string().uuid(),
  classroomId: optionalUuid,
  academicYearId: optionalUuid,
  semesterId: optionalUuid,
  educationLevel: educationLevelSchema.optional(),
  phase: phaseSchema,
  documentType: documentTypeSchema,
  title: z.string().trim().min(3).max(220),
  content: contentSchema,
  completionPercentage: z.coerce.number().int().min(0).max(100).default(0),
  sourceDocumentIds: z.array(z.string().uuid()).max(50).default([]),
});

export const updateDocumentSchema = z.object({
  teacherId: optionalUuid,
  subjectId: z.string().uuid().optional(),
  classroomId: optionalUuid,
  academicYearId: optionalUuid,
  semesterId: optionalUuid,
  educationLevel: educationLevelSchema.optional(),
  phase: phaseSchema.optional(),
  title: z.string().trim().min(3).max(220).optional(),
  content: contentSchema.optional(),
  completionPercentage: z.coerce.number().int().min(0).max(100).optional(),
});

export const transitionReasonSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

export const createRelationSchema = z.object({
  sourceDocumentId: z.string().uuid(),
  relationType: documentRelationTypeSchema.default('DERIVED_FROM'),
  sequence: z.coerce.number().int().positive().optional(),
});

export const reorderRelationsSchema = z.object({
  relations: z
    .array(
      z.object({
        relationId: z.string().uuid(),
        sequence: z.coerce.number().int().positive(),
      }),
    )
    .min(1)
    .max(100),
});
