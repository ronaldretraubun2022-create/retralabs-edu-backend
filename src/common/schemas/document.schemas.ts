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
  revision: z.coerce.number().int().positive(),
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
  revision: z.coerce.number().int().positive(),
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

export const createApprovalRequestSchema = z.object({
  assignedToId: z.string().uuid(),
  message: z.string().trim().max(1000).optional(),
  note: z.string().trim().max(1000).optional(),
  revision: z.coerce.number().int().positive(),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REQUEST_REVISION']),
  comment: z.string().trim().max(1000).optional(),
  decisionNote: z.string().trim().max(1000).optional(),
  revision: z.coerce.number().int().positive(),
});

export const approvalRequestListQuerySchema = listQuerySchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REVISION_REQUESTED', 'CANCELLED']).optional(),
  documentType: documentTypeSchema.optional(),
  requestedById: z.string().uuid().optional(),
  assignedToId: z.string().uuid().optional(),
  academicYearId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  sortBy: z.enum(['requestedAt', 'decidedAt', 'createdAt', 'updatedAt']).default('requestedAt'),
});

export const cancelApprovalRequestSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

export const createDocumentVersionSchema = z.object({
  changeSummary: z.string().trim().max(1000).optional(),
});

export const restoreDocumentVersionSchema = z.object({
  revision: z.coerce.number().int().positive(),
});

export const compareDocumentVersionsQuerySchema = z.object({
  fromVersionId: z.string().uuid(),
  toVersionId: z.string().uuid(),
});

export const createDocumentCommentSchema = z.object({
  parentId: z.string().uuid().optional().nullable(),
  content: z.string().trim().min(1).max(4000),
  sectionKey: z.string().trim().max(255).optional(),
});

export const updateDocumentCommentSchema = z.object({
  content: z.string().trim().min(1).max(4000).optional(),
  sectionKey: z.string().trim().max(255).optional().nullable(),
});

export const fileMetadataSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(120),
  sizeBytes: z.coerce
    .number()
    .int()
    .positive()
    .max(100 * 1024 * 1024),
  storageKey: z.string().trim().min(3).max(500),
  checksum: z.string().trim().min(8).max(128).optional(),
});

export const fileAttachmentCategorySchema = z.enum([
  'SUPPORTING_DOCUMENT',
  'REFERENCE',
  'IMAGE',
  'SIGNATURE',
  'EXPORT',
  'OTHER',
]);

export const createAttachmentSchema = z.object({
  originalName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(160),
  category: fileAttachmentCategorySchema.default('OTHER'),
  contentBase64: z.string().trim().min(1),
});

export const exportDocumentSchema = z.object({
  format: z.enum(['DOCX', 'PDF', 'JSON']).default('JSON'),
});

export const auditLogQuerySchema = listQuerySchema.extend({
  action: z.string().trim().max(120).optional(),
  entityType: z.string().trim().max(120).optional(),
  entityId: z.string().uuid().optional(),
  actorId: z.string().uuid().optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
});
