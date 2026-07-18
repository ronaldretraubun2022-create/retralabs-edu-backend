import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError, conflict, forbidden, notFound, validationError } from '../../common/errors/app-error.js';
import { uuidParamSchema } from '../../common/schemas/common.schemas.js';
import {
  approvalDecisionSchema,
  approvalRequestListQuerySchema,
  auditLogQuerySchema,
  cancelApprovalRequestSchema,
  compareDocumentVersionsQuerySchema,
  createApprovalRequestSchema,
  createAttachmentSchema,
  createDocumentCommentSchema,
  createDocumentSchema,
  createRelationSchema,
  createDocumentVersionSchema,
  documentListQuerySchema,
  exportDocumentSchema,
  fileMetadataSchema,
  reorderRelationsSchema,
  restoreDocumentVersionSchema,
  transitionReasonSchema,
  updateDocumentCommentSchema,
  updateDocumentSchema,
} from '../../common/schemas/document.schemas.js';
import { ensureSchool } from '../../common/utils/crud.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import { getActiveSchoolId, requireTenantRole } from '../auth/auth.guard.js';
import { tenantReadRoles } from '../auth/roles.js';
import { assertFeatureEnabled } from '../billing/feature-gate.js';
import { assertStorageAvailable, recordUsage } from '../billing/usage.js';
import { renderDocumentExport } from './export-renderer.js';
import {
  purgeLocalFile,
  quarantineLocalFile,
  readLocalFile,
  restoreQuarantinedLocalFile,
  sanitizeDownloadFileName,
  saveLocalFile,
} from './storage.js';

const documentReviewRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'SUPERVISOR'] as any[];
const documentApproveRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'] as any[];
const documentArchiveRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'] as any[];
const documentWriteRoles = ['OWNER', 'SCHOOL_ADMIN', 'TEACHER', 'OPERATOR'] as any[];
const documentCommentRoles = [
  'OWNER',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'TEACHER',
  'OPERATOR',
  'SUPERVISOR',
] as any[];
const attachmentUploadRoles = ['OWNER', 'SCHOOL_ADMIN', 'TEACHER', 'OPERATOR'] as any[];
const attachmentDeleteRoles = ['OWNER', 'SCHOOL_ADMIN', 'OPERATOR'] as any[];
const auditReadRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'SUPERVISOR'] as any[];
const documentExportRoles = [
  'OWNER',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'TEACHER',
  'OPERATOR',
  'SUPERVISOR',
] as any[];

const workflowSources: Record<string, string[]> = {
  CP: [],
  ACP: ['CP'],
  TP: ['ACP'],
  ATP: ['TP'],
  PROTA: ['ATP'],
  PROSEM: ['PROTA'],
  RPP: ['PROSEM', 'ATP', 'TP', 'CP'],
  MODUL: ['PROSEM', 'ATP', 'TP', 'CP'],
  KKTP: ['TP'],
  ASESMEN: ['KKTP', 'TP'],
};

const sortedByCreatedAt = (sortBy: string, sortOrder: 'asc' | 'desc') => ({
  [['createdAt', 'updatedAt', 'code', 'title', 'documentType', 'status'].includes(sortBy)
    ? sortBy
    : 'createdAt']: sortOrder,
});

const textSearchWhere = (search: string | undefined) =>
  search
    ? {
        OR: [
          { code: { contains: search, mode: 'insensitive' } },
          { title: { contains: search, mode: 'insensitive' } },
        ],
      }
    : {};

const listWhere = (schoolId: string, query: any) => ({
  schoolId,
  ...(query.includeDeleted ? {} : { deletedAt: null }),
  ...(query.documentType ? { documentType: query.documentType } : {}),
  ...(query.status ? { status: query.status } : {}),
  ...(query.teacherId ? { teacherId: query.teacherId } : {}),
  ...(query.subjectId ? { subjectId: query.subjectId } : {}),
  ...(query.classroomId ? { classroomId: query.classroomId } : {}),
  ...(query.phase ? { phase: query.phase } : {}),
  ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
  ...(query.semesterId ? { semesterId: query.semesterId } : {}),
  ...(query.educationLevel ? { educationLevel: query.educationLevel } : {}),
  ...textSearchWhere(query.search),
});

const timeToMinutes = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

const schedulePayload = (content: unknown) => {
  const data = (content && typeof content === 'object' ? content : {}) as Record<string, any>;
  const schedule = (
    data.schedule && typeof data.schedule === 'object' ? data.schedule : data
  ) as Record<string, any>;
  const day = typeof schedule.day === 'string' ? schedule.day.trim().toUpperCase() : null;
  const room = typeof schedule.room === 'string' ? schedule.room.trim().toUpperCase() : null;
  const start = timeToMinutes(schedule.startTime);
  const end = timeToMinutes(schedule.endTime);
  if (!day || start === null || end === null || start >= end) {
    throw validationError('Jadwal mengajar wajib memiliki day, startTime, dan endTime valid.');
  }
  return { day, room, start, end };
};

const overlaps = (left: { start: number; end: number }, right: { start: number; end: number }) =>
  left.start < right.end && right.start < left.end;

const ensureScheduleAvailable = async (
  schoolId: string,
  data: any,
  excludeId?: string,
  delegate: typeof prisma = prisma,
) => {
  if (data.documentType !== 'JADWAL_MENGAJAR') return;
  const schedule = schedulePayload(data.content);
  const existing = await delegate.curriculumDocument.findMany({
    where: {
      schoolId,
      documentType: 'JADWAL_MENGAJAR',
      deletedAt: null,
      status: { not: 'ARCHIVED' },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });

  for (const item of existing) {
    const otherSchedule = schedulePayload(item.content);
    if (schedule.day !== otherSchedule.day || !overlaps(schedule, otherSchedule)) continue;
    const sameTeacher = data.teacherId && item.teacherId === data.teacherId;
    const sameClassroom = data.classroomId && item.classroomId === data.classroomId;
    const sameRoom = schedule.room && otherSchedule.room && schedule.room === otherSchedule.room;
    if (sameTeacher || sameClassroom || sameRoom) {
      throw conflict('Jadwal mengajar bentrok dengan jadwal aktif lain.');
    }
  }
};

const ensureSameSchoolRecord = async (
  delegate: keyof Pick<
    typeof prisma,
    'teacher' | 'subject' | 'classroom' | 'academicYear' | 'semester'
  >,
  schoolId: string,
  id: string,
  message: string,
) => {
  const item = await (prisma[delegate] as any).findFirst({
    where: { id, schoolId, deletedAt: null },
  });
  if (!item) throw validationError(message);
  return item;
};

const validateDocumentData = async (schoolId: string, data: any, existing?: any) => {
  const school = await ensureSchool(schoolId);
  const next = { ...existing, ...data };
  const updates = { ...data };

  const subjectId = next.subjectId;
  if (!subjectId) throw validationError('Mata pelajaran wajib diisi.');
  const subject = await ensureSameSchoolRecord(
    'subject',
    schoolId,
    subjectId,
    'Mata pelajaran harus berasal dari sekolah yang sama.',
  );

  const educationLevel = data.educationLevel ?? existing?.educationLevel ?? school.educationLevel;
  if (educationLevel !== school.educationLevel || subject.educationLevel !== educationLevel) {
    throw validationError('Jenjang dokumen harus sesuai dengan sekolah dan mata pelajaran.');
  }
  updates.educationLevel = educationLevel;

  if (next.teacherId) {
    await ensureSameSchoolRecord(
      'teacher',
      schoolId,
      next.teacherId,
      'Guru harus berasal dari sekolah yang sama.',
    );
  }
  if (next.classroomId) {
    const classroom = await ensureSameSchoolRecord(
      'classroom',
      schoolId,
      next.classroomId,
      'Kelas harus berasal dari sekolah yang sama.',
    );
    if (classroom.educationLevel !== educationLevel || classroom.phase !== next.phase) {
      throw validationError('Kelas harus sesuai dengan jenjang dan fase dokumen.');
    }
  }
  if (next.academicYearId) {
    await ensureSameSchoolRecord(
      'academicYear',
      schoolId,
      next.academicYearId,
      'Tahun ajaran harus berasal dari sekolah yang sama.',
    );
  }
  if (next.semesterId) {
    const semester = await ensureSameSchoolRecord(
      'semester',
      schoolId,
      next.semesterId,
      'Semester harus berasal dari sekolah yang sama.',
    );
    if (next.academicYearId && semester.academicYearId !== next.academicYearId) {
      throw validationError('Semester harus sesuai dengan tahun ajaran dokumen.');
    }
  }

  return { updates, subject };
};

const ensureEditable = (document: any) => {
  if (document.status === 'APPROVED')
    throw new AppError(
      'DOCUMENT_REVISION_CONFLICT',
      'Dokumen APPROVED tidak dapat diedit langsung.',
      409,
    );
  if (document.status === 'ARCHIVED')
    throw new AppError(
      'DOCUMENT_REVISION_CONFLICT',
      'Dokumen ARCHIVED bersifat read-only.',
      409,
    );
};

const assertDocumentRevision = (document: any, revision?: number) => {
  if (revision === undefined) return;
  if (document.revision !== revision) {
    throw new AppError('DOCUMENT_REVISION_CONFLICT', 'Revision dokumen sudah berubah.', 409);
  }
};

const incrementRevision = (document: any) => ({
  revision: Number(document.revision ?? 1) + 1,
});

const ensureRelationCompatible = (source: any, target: any) => {
  if (source.id === target.id)
    throw validationError('Dokumen tidak dapat berelasi dengan dirinya sendiri.');
  if (source.schoolId !== target.schoolId) throw validationError('Relasi lintas sekolah ditolak.');

  const allowedSources = workflowSources[target.documentType] ?? [];
  if (target.documentType === 'CP')
    throw validationError('CP tidak boleh memiliki sumber dokumen.');
  if (!allowedSources.includes(source.documentType)) {
    throw validationError('Relasi dokumen tidak mengikuti workflow valid.');
  }

  for (const field of [
    'educationLevel',
    'subjectId',
    'classroomId',
    'phase',
    'academicYearId',
    'semesterId',
  ]) {
    if (source[field] && target[field] && source[field] !== target[field]) {
      throw validationError('Sumber dokumen tidak konsisten dengan metadata target.');
    }
  }
};

const ensureRequiredSources = async (
  target: any,
  sourceIds: string[],
  delegate: typeof prisma = prisma,
) => {
  const uniqueSourceIds = [...new Set(sourceIds)];
  if (target.documentType === 'CP' && uniqueSourceIds.length > 0) {
    throw validationError('CP tidak memiliki sumber.');
  }
  if ((workflowSources[target.documentType] ?? []).length > 0 && uniqueSourceIds.length === 0) {
    throw validationError(`${target.documentType} wajib memiliki sumber dokumen.`);
  }
  if (target.documentType === 'ASESMEN') {
    const sources = await delegate.curriculumDocument.findMany({
      where: { id: { in: uniqueSourceIds }, schoolId: target.schoolId, deletedAt: null },
    });
    const sourceTypes = new Set(sources.map((item) => item.documentType));
    if (!sourceTypes.has('KKTP') || !sourceTypes.has('TP')) {
      throw validationError('ASESMEN wajib memiliki sumber KKTP dan TP.');
    }
  }
};

const createRelations = async (delegate: typeof prisma, target: any, sourceIds: string[]) => {
  const uniqueSourceIds = [...new Set(sourceIds)];
  await ensureRequiredSources(target, uniqueSourceIds, delegate);
  let sequence = 1;
  for (const sourceId of uniqueSourceIds) {
    const source = await delegate.curriculumDocument.findFirst({
      where: { id: sourceId, schoolId: target.schoolId, deletedAt: null },
    });
    if (!source) throw validationError('Sumber dokumen tidak ditemukan pada tenant aktif.');
    ensureRelationCompatible(source, target);
    await delegate.documentRelation.create({
      data: {
        sourceDocumentId: source.id,
        targetDocumentId: target.id,
        relationType: 'DERIVED_FROM',
        sequence,
      },
    });
    sequence += 1;
  }
};

const ensureRelationDeleteKeepsWorkflow = async (target: any, relationId: string) => {
  const remainingRelations = await prisma.documentRelation.findMany({
    where: { targetDocumentId: target.id, id: { not: relationId } },
  });
  await ensureRequiredSources(
    target,
    remainingRelations.map((relation) => relation.sourceDocumentId),
  );
};

const nextCode = async (delegate: typeof prisma, data: any, subjectCode: string) => {
  const lockKey = `curriculum-document:${data.schoolId}:${data.documentType}:${data.subjectId}:${data.phase}`;
  await delegate.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  const sequenceNumber =
    (await delegate.curriculumDocument.count({
      where: {
        schoolId: data.schoolId,
        documentType: data.documentType,
        subjectId: data.subjectId,
        phase: data.phase,
      },
    })) + 1;
  const code = `${data.documentType}-${subjectCode}-${data.phase}-${String(sequenceNumber).padStart(2, '0')}`;
  if (code.includes('MAPEL'))
    throw validationError('Generator kode tidak boleh menghasilkan MAPEL.');
  return { code, sequenceNumber };
};

const changeStatus = async (
  document: any,
  toStatus: string,
  userId: string | null | undefined,
  reason?: string,
  delegate: typeof prisma = prisma,
  revision?: number,
) => {
  const allowed: Record<string, string[]> = {
    DRAFT: ['REVIEW', 'ARCHIVED'],
    REVISION: ['REVIEW', 'ARCHIVED'],
    REVIEW: ['APPROVED', 'REVISION', 'ARCHIVED'],
    APPROVED: ['ARCHIVED'],
    ARCHIVED: [],
  };
  if (!allowed[document.status]?.includes(toStatus)) {
    throw validationError('Transisi status dokumen tidak valid.');
  }
  assertDocumentRevision(document, revision);

  const updateResult = await delegate.curriculumDocument.updateMany({
    where: { id: document.id, revision: document.revision },
    data: {
      status: toStatus as any,
      ...incrementRevision(document),
      updatedById: userId ?? null,
      ...(toStatus === 'APPROVED' ? { approvedById: userId ?? null, approvedAt: new Date() } : {}),
    },
  });
  if (updateResult.count !== 1) {
    throw new AppError('DOCUMENT_REVISION_CONFLICT', 'Revision dokumen sudah berubah.', 409);
  }
  const updated = await delegate.curriculumDocument.findFirst({ where: { id: document.id } });
  await delegate.documentStatusHistory.create({
    data: {
      documentId: document.id,
      fromStatus: document.status,
      toStatus: toStatus as any,
      changedById: userId ?? null,
      reason,
    },
  });
  return updated;
};

const getDocument = async (schoolId: string, id: string, includeDeleted = false) => {
  const document = await prisma.curriculumDocument.findFirst({
    where: { id, schoolId, ...(includeDeleted ? {} : { deletedAt: null }) },
  });
  if (!document) throw notFound('Dokumen tidak ditemukan.');
  return document;
};

const nextDocumentVersionNumber = async (documentId: string, delegate: typeof prisma = prisma) => {
  await (delegate as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-version:${documentId}`}))`;
  return (await delegate.documentVersion.count({ where: { documentId } })) + 1;
};

const documentVersionSnapshot = (document: any, versionNumber: number, changeSummary?: string) => ({
  schoolId: document.schoolId,
  documentId: document.id,
  versionNumber,
  title: document.title,
  status: document.status,
  content: document.content,
  metadata: {
    code: document.code,
    documentType: document.documentType,
    subjectId: document.subjectId,
    classroomId: document.classroomId,
    teacherId: document.teacherId,
    academicYearId: document.academicYearId,
    semesterId: document.semesterId,
    educationLevel: document.educationLevel,
    phase: document.phase,
    completionPercentage: document.completionPercentage,
  },
  changeSummary,
});

const clientIp = (request: FastifyRequest) =>
  request.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() || request.ip;

const sensitiveKeyPattern =
  /password|token|secret|authorization|cookie|hash|contentbase64|binary|reset|refresh/i;

const safeAuditValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map((item) => safeAuditValue(item));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !sensitiveKeyPattern.test(key))
        .map(([key, nested]) => [key, safeAuditValue(nested)]),
    );
  }
  if (typeof value === 'string' && /bearer\s+|authorization:|set-cookie:|cookie:/i.test(value)) {
    return '[REDACTED]';
  }
  return value;
};

const safeAuditMetadata = (metadata: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(metadata)
      .filter(([key]) => !sensitiveKeyPattern.test(key))
      .map(([key, value]) => [key, safeAuditValue(value)]),
  );

const auditLog = async (
  request: FastifyRequest,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: Record<string, unknown> = {},
  delegate: typeof prisma = prisma,
) =>
  delegate.auditLog.create({
    data: {
      schoolId: request.auth?.activeSchoolId ?? null,
      actorId: request.auth?.userId ?? null,
      action,
      entityType,
      entityId,
      metadata: safeAuditMetadata(metadata) as any,
      ipAddress: clientIp(request)?.slice(0, 64),
      userAgent: request.headers['user-agent']?.slice(0, 255),
      requestId: request.id,
    },
  });

const assertApprovePermission = (request: FastifyRequest) => {
  if (request.auth?.systemRole === 'SUPER_ADMIN') return;
  if (!request.auth?.schoolRole || !documentApproveRoles.includes(request.auth.schoolRole)) {
    throw new AppError(
      'APPROVAL_PERMISSION_DENIED',
      'User tidak memiliki permission approve dokumen.',
      403,
    );
  }
};

const lockApprovalRequest = async (documentId: string, delegate: typeof prisma = prisma) => {
  await (delegate as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`approval-request:${documentId}`}))`;
};

const hasRole = (request: FastifyRequest, roles: any[]) =>
  request.auth?.systemRole === 'SUPER_ADMIN' ||
  (!!request.auth?.schoolRole && roles.includes(request.auth.schoolRole));

const ensureAssignedApprover = async (schoolId: string, assignedToId: string) => {
  const membership = await prisma.schoolMembership.findFirst({
    where: {
      schoolId,
      userId: assignedToId,
      status: 'ACTIVE',
      deletedAt: null,
      role: { in: documentApproveRoles as any },
    },
  });
  if (!membership) {
    throw new AppError(
      'APPROVAL_PERMISSION_DENIED',
      'Assigned approver tidak memiliki membership approval aktif.',
      403,
    );
  }
};

const decodeBase64File = (contentBase64: string) => {
  try {
    return Buffer.from(contentBase64, 'base64');
  } catch {
    throw validationError('contentBase64 tidak valid.');
  }
};

const getAttachment = async (schoolId: string, id: string, includeDeleted = false) => {
  const attachment = await prisma.fileAttachment.findFirst({
    where: { id, schoolId, ...(includeDeleted ? {} : { deletedAt: null }) },
  });
  if (!attachment) throw new AppError('FILE_NOT_FOUND', 'Attachment tidak ditemukan.', 404);
  return attachment;
};

const getExportJob = async (schoolId: string, id: string) => {
  const job = await prisma.exportJob.findFirst({
    where: { id, schoolId },
    include: { fileAttachment: true },
  });
  if (!job) throw notFound('Export job tidak ditemukan.');
  return job;
};

const getDocumentForExport = async (schoolId: string, id: string) => {
  const document = await prisma.curriculumDocument.findFirst({
    where: { id, schoolId, deletedAt: null },
    include: {
      school: true,
      academicYear: true,
      semester: true,
      teacher: true,
      subject: true,
      classroom: true,
    },
  });
  if (!document) throw notFound('Dokumen tidak ditemukan.');
  return document;
};

const safeExportFileName = (document: any, extension: string) =>
  sanitizeDownloadFileName(`${document.code}-${document.revision}.${extension}`.toLowerCase());

export const documentRoutes = async (app: FastifyInstance) => {
  const readGuard = requireTenantRole(tenantReadRoles);
  const writeGuard = requireTenantRole(documentWriteRoles);
  const reviewGuard = requireTenantRole(documentReviewRoles);
  const approveGuard = requireTenantRole(documentApproveRoles);
  const archiveGuard = requireTenantRole(documentArchiveRoles);
  const exportGuard = requireTenantRole(documentExportRoles);
  const commentGuard = requireTenantRole(documentCommentRoles);
  const attachmentUploadGuard = requireTenantRole(attachmentUploadRoles);
  const attachmentDeleteGuard = requireTenantRole(attachmentDeleteRoles);
  const auditGuard = requireTenantRole(auditReadRoles);

  app.post('/documents', writeGuard, async (request: FastifyRequest, reply) => {
    const schoolId = getActiveSchoolId(request);
    const parsed = createDocumentSchema.parse(request.body);
    const { sourceDocumentIds, ...documentInput } = parsed;
    const { updates, subject } = await validateDocumentData(schoolId, documentInput);

    await ensureScheduleAvailable(schoolId, { ...documentInput, ...updates });

    const created = await prisma.$transaction(async (tx) => {
      const baseData = { ...documentInput, ...updates, schoolId };
      const generated = await nextCode(tx as any, baseData, subject.code);
      const document = await tx.curriculumDocument.create({
        data: {
          ...baseData,
          ...generated,
          status: 'DRAFT',
          createdById: request.auth?.userId ?? null,
          updatedById: request.auth?.userId ?? null,
        },
      });
      await tx.documentStatusHistory.create({
        data: {
          documentId: document.id,
          fromStatus: null,
          toStatus: 'DRAFT',
          changedById: request.auth?.userId ?? null,
          reason: 'Dokumen dibuat.',
        },
      });
      await createRelations(tx as any, document, sourceDocumentIds);
      return document;
    });

    return reply.status(201).send(success(created));
  });

  app.get('/documents', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const query = documentListQuerySchema.parse(request.query);
    const where = listWhere(schoolId, query) as any;
    const [data, total] = await Promise.all([
      prisma.curriculumDocument.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: sortedByCreatedAt(query.sortBy, query.sortOrder),
      }),
      prisma.curriculumDocument.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/documents/:id', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    return success(await getDocument(schoolId, id, true));
  });

  app.patch('/documents/:id', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await getDocument(schoolId, id);
    ensureEditable(existing);
    const parsed = updateDocumentSchema.parse(request.body);
    assertDocumentRevision(existing, parsed.revision);
    const { revision, ...documentPatch } = parsed;
    const { updates } = await validateDocumentData(schoolId, documentPatch, existing);
    const next = { ...existing, ...updates };
    await ensureScheduleAvailable(schoolId, next, id);
    const updated = await prisma.$transaction(async (tx) => {
      const versionNumber = await nextDocumentVersionNumber(id, tx as any);
      await tx.documentVersion.create({
        data: {
          ...documentVersionSnapshot(existing, versionNumber, 'Snapshot sebelum update dokumen.'),
          createdById: request.auth?.userId ?? null,
        },
      });
      const result = await tx.curriculumDocument.updateMany({
        where: { id, schoolId, revision },
        data: {
          ...updates,
          ...incrementRevision(existing),
          updatedById: request.auth?.userId ?? null,
        },
      });
      if (result.count !== 1) {
        throw new AppError('DOCUMENT_REVISION_CONFLICT', 'Revision dokumen sudah berubah.', 409);
      }
      const nextDocument = await tx.curriculumDocument.findFirst({ where: { id, schoolId } });
      await auditLog(
        request,
        'VERSION_CREATE',
        'CurriculumDocument',
        id,
        { versionNumber, reason: 'document_update' },
        tx as any,
      );
      return nextDocument;
    });
    return success(updated);
  });

  app.delete('/documents/:id', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await getDocument(schoolId, id);
    ensureEditable(existing);
    const child = await prisma.documentRelation.findFirst({ where: { sourceDocumentId: id } });
    if (child) throw conflict('Dokumen induk yang memiliki turunan tidak boleh dihapus.');
    return success(
      await prisma.curriculumDocument.update({
        where: { id },
        data: { deletedAt: new Date(), updatedById: request.auth?.userId ?? null },
      }),
    );
  });

  app.patch('/documents/:id/restore', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id, true);
    assertDocumentRevision(document, body.revision);
    const restored = await prisma.$transaction(async (tx) => {
      const result = await tx.curriculumDocument.updateMany({
        where: { id, schoolId, revision: body.revision },
        data: { deletedAt: null, updatedById: request.auth?.userId ?? null },
      });
      if (result.count !== 1) {
        throw new AppError('DOCUMENT_REVISION_CONFLICT', 'Revision dokumen sudah berubah.', 409);
      }
      await auditLog(
        request,
        'RESTORE',
        'CurriculumDocument',
        id,
        { reason: body.reason },
        tx as any,
      );
      return tx.curriculumDocument.findFirst({ where: { id, schoolId } });
    });
    return success(restored);
  });

  app.post('/documents/:id/submit-review', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id);
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await changeStatus(
        document,
        'REVIEW',
        request.auth?.userId,
        body.reason,
        tx as any,
        body.revision,
      );
      await auditLog(
        request,
        'SUBMIT_REVIEW',
        'CurriculumDocument',
        id,
        { fromStatus: document.status, toStatus: 'REVIEW' },
        tx as any,
      );
      return changed;
    });
    return success(updated);
  });

  app.post('/documents/:id/request-revision', reviewGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id);
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await changeStatus(
        document,
        'REVISION',
        request.auth?.userId,
        body.reason,
        tx as any,
        body.revision,
      );
      await auditLog(
        request,
        'REQUEST_REVISION',
        'CurriculumDocument',
        id,
        { fromStatus: document.status, toStatus: 'REVISION' },
        tx as any,
      );
      return changed;
    });
    return success(updated);
  });

  app.post('/documents/:id/approve', approveGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id);
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await changeStatus(
        document,
        'APPROVED',
        request.auth?.userId,
        body.reason,
        tx as any,
        body.revision,
      );
      await auditLog(
        request,
        'APPROVE',
        'CurriculumDocument',
        id,
        { fromStatus: document.status, toStatus: 'APPROVED' },
        tx as any,
      );
      return changed;
    });
    return success(updated);
  });

  app.post('/documents/:id/approval-requests', writeGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = createApprovalRequestSchema.parse(request.body ?? {});
    await ensureAssignedApprover(schoolId, body.assignedToId);
    const document = await getDocument(schoolId, id);
    assertDocumentRevision(document, body.revision);
    if (document.status === 'APPROVED' || document.status === 'ARCHIVED') {
      throw new AppError(
        'INVALID_APPROVAL_TRANSITION',
        'Dokumen APPROVED atau ARCHIVED tidak dapat membuat approval request baru.',
        422,
      );
    }

    const approvalRequest = await prisma
      .$transaction(async (tx) => {
        await lockApprovalRequest(id, tx as any);
        const existing = await tx.documentApprovalRequest.findFirst({
          where: { schoolId, documentId: id, status: 'PENDING' },
        });
        if (existing) {
          throw new AppError(
            'APPROVAL_REQUEST_ALREADY_ACTIVE',
            'Approval request aktif sudah tersedia.',
            409,
          );
        }
        const nextDocument =
          document.status === 'REVIEW'
            ? document
            : await changeStatus(
                document,
                'REVIEW',
                request.auth?.userId,
                body.message ?? body.note,
                tx as any,
                body.revision,
              );
        const created = await tx.documentApprovalRequest.create({
          data: {
            schoolId,
            documentId: id,
            requestedById: request.auth?.userId ?? null,
            assignedToId: body.assignedToId,
            note: body.message ?? body.note,
            message: body.message ?? body.note,
          },
        });
        await auditLog(
          request,
          'SUBMIT_REVIEW',
          'CurriculumDocument',
          id,
          { approvalRequestId: created.id, documentStatus: nextDocument?.status ?? 'REVIEW' },
          tx as any,
        );
        return created;
      })
      .catch((error) => {
        if (error instanceof AppError) throw error;
        if ((error as any)?.code === 'P2002') {
          throw new AppError(
            'APPROVAL_REQUEST_ALREADY_ACTIVE',
            'Approval request aktif sudah tersedia.',
            409,
          );
        }
        throw error;
      });

    return reply.status(201).send(success(approvalRequest));
  });

  app.get('/documents/:id/approval-requests', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.documentApprovalRequest.findMany({
        where: { schoolId, documentId: id },
        orderBy: { requestedAt: 'desc' },
      }),
    );
  });

  app.get('/approval-requests', reviewGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const query = approvalRequestListQuerySchema.parse(request.query);
    const where = {
      schoolId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.requestedById ? { requestedById: query.requestedById } : {}),
      ...(query.assignedToId ? { assignedToId: query.assignedToId } : {}),
      document: {
        ...(query.documentType ? { documentType: query.documentType } : {}),
        ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
        ...(query.semesterId ? { semesterId: query.semesterId } : {}),
      },
    } as any;
    const [data, total] = await Promise.all([
      prisma.documentApprovalRequest.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { [query.sortBy]: query.sortOrder },
      }),
      prisma.documentApprovalRequest.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/approval-requests/:id', reviewGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const approvalRequest = await prisma.documentApprovalRequest.findFirst({
      where: { id, schoolId },
    });
    if (!approvalRequest) throw notFound('Approval request tidak ditemukan.');
    return success(approvalRequest);
  });

  const decideApprovalRequest = async (
    request: FastifyRequest,
    reply: any,
    decision: 'APPROVE' | 'REQUEST_REVISION',
    approvalRequestId?: string,
  ) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse({ id: approvalRequestId ?? (request.params as any).id });
    const body = approvalDecisionSchema.parse({ ...(request.body as any), decision });
    if (decision === 'APPROVE') assertApprovePermission(request);
    const approvalRequest = await prisma.documentApprovalRequest.findFirst({
      where: { id, schoolId, status: 'PENDING' },
    });
    if (!approvalRequest) {
      throw new AppError(
        'INVALID_APPROVAL_TRANSITION',
        'Approval request aktif tidak ditemukan.',
        422,
      );
    }
    if (
      decision === 'APPROVE' &&
      request.auth?.systemRole !== 'SUPER_ADMIN' &&
      request.auth?.userId !== approvalRequest.assignedToId &&
      !hasRole(request, ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'])
    ) {
      throw new AppError('APPROVAL_PERMISSION_DENIED', 'Approval hanya boleh oleh approver.', 403);
    }
    const document = await getDocument(schoolId, approvalRequest.documentId);
    assertDocumentRevision(document, body.revision);

    const result = await prisma.$transaction(async (tx) => {
      const status = decision === 'APPROVE' ? 'APPROVED' : 'REVISION_REQUESTED';
      const targetStatus = decision === 'APPROVE' ? 'APPROVED' : 'REVISION';
      const now = new Date();
      const updatedRequestResult = await tx.documentApprovalRequest.updateMany({
        where: { id, schoolId, status: 'PENDING' },
        data: {
          status: status as any,
          decisionNote: body.decisionNote ?? body.comment,
          decidedById: request.auth?.userId ?? null,
          decidedAt: now,
          resolvedAt: now,
        },
      });
      if (updatedRequestResult.count !== 1) {
        throw new AppError(
          'INVALID_APPROVAL_TRANSITION',
          'Approval request aktif tidak ditemukan.',
          422,
        );
      }
      await tx.documentApprovalDecisionRecord.create({
        data: {
          schoolId,
          documentId: document.id,
          approvalRequestId: id,
          decidedById: request.auth?.userId ?? null,
          decision: decision as any,
          comment: body.decisionNote ?? body.comment,
        },
      });
      await changeStatus(
        document,
        targetStatus,
        request.auth?.userId,
        body.decisionNote ?? body.comment,
        tx as any,
        body.revision,
      );
      await auditLog(
        request,
        decision === 'APPROVE' ? 'APPROVE' : 'REQUEST_REVISION',
        'DocumentApprovalRequest',
        id,
        { documentId: document.id, status },
        tx as any,
      );
      const updatedRequest = await tx.documentApprovalRequest.findFirst({ where: { id, schoolId } });
      return updatedRequest;
    });
    return reply.status(201).send(success(result));
  };

  app.post('/approval-requests/:id/approve', approveGuard, async (request, reply) =>
    decideApprovalRequest(request, reply, 'APPROVE'),
  );

  app.post('/approval-requests/:id/request-revision', reviewGuard, async (request, reply) =>
    decideApprovalRequest(request, reply, 'REQUEST_REVISION'),
  );

  app.post('/approval-requests/:id/cancel', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = cancelApprovalRequestSchema.parse(request.body ?? {});
    const approvalRequest = await prisma.documentApprovalRequest.findFirst({
      where: { id, schoolId, status: 'PENDING' },
    });
    if (!approvalRequest) {
      throw new AppError(
        'INVALID_APPROVAL_TRANSITION',
        'Approval request aktif tidak ditemukan.',
        422,
      );
    }
    if (
      request.auth?.systemRole !== 'SUPER_ADMIN' &&
      request.auth?.userId !== approvalRequest.requestedById &&
      !hasRole(request, ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'])
    ) {
      throw forbidden('Cancel hanya boleh oleh requester atau role berwenang.');
    }
    const cancelled = await prisma.$transaction(async (tx) => {
      const updated = await tx.documentApprovalRequest.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          decisionNote: body.reason,
          decidedById: request.auth?.userId ?? null,
          decidedAt: new Date(),
        },
      });
      await auditLog(
        request,
        'UPDATE',
        'DocumentApprovalRequest',
        id,
        { documentId: approvalRequest.documentId, status: 'CANCELLED' },
        tx as any,
      );
      return updated;
    });
    return success(cancelled);
  });

  app.post(
    '/documents/:id/approval-requests/:approvalId/decisions',
    reviewGuard,
    async (request, reply) => {
      const body = approvalDecisionSchema.parse(request.body);
      return decideApprovalRequest(
        request,
        reply,
        body.decision === 'APPROVE' ? 'APPROVE' : 'REQUEST_REVISION',
        (request.params as any).approvalId,
      );
    },
  );

  app.post('/documents/:id/versions', writeGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = createDocumentVersionSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id, true);

    const version = await prisma.$transaction(async (tx) => {
      const versionNumber = await nextDocumentVersionNumber(id, tx as any);
      const created = await tx.documentVersion.create({
        data: {
          ...documentVersionSnapshot(document, versionNumber, body.changeSummary),
          createdById: request.auth?.userId ?? null,
        },
      });
      await auditLog(
        request,
        'VERSION_CREATE',
        'CurriculumDocument',
        id,
        { versionId: created.id, versionNumber },
        tx as any,
      );
      return created;
    });

    return reply.status(201).send(success(version));
  });

  app.get('/documents/:id/versions', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.documentVersion.findMany({
        where: { schoolId, documentId: id },
        orderBy: { versionNumber: 'desc' },
      }),
    );
  });

  app.get('/documents/:id/versions/compare', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const query = compareDocumentVersionsQuerySchema.parse(request.query);
    await getDocument(schoolId, id, true);
    const versions = await prisma.documentVersion.findMany({
      where: {
        schoolId,
        documentId: id,
        id: { in: [query.fromVersionId, query.toVersionId] },
      },
    });
    const from = versions.find((version) => version.id === query.fromVersionId);
    const to = versions.find((version) => version.id === query.toVersionId);
    if (!from || !to) {
      throw new AppError('VERSION_NOT_FOUND', 'Versi dokumen tidak ditemukan.', 404);
    }
    const fields = ['title', 'status', 'content', 'changeSummary'];
    return success({
      fromVersionId: from.id,
      toVersionId: to.id,
      changes: fields
        .map((field) => ({
          field,
          changed: JSON.stringify((from as any)[field]) !== JSON.stringify((to as any)[field]),
          from: (from as any)[field],
          to: (to as any)[field],
        }))
        .filter((item) => item.changed),
    });
  });

  app.get('/documents/:id/versions/:versionId', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; versionId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: versionId } = uuidParamSchema.parse({ id: params.versionId });
    await getDocument(schoolId, id, true);
    const version = await prisma.documentVersion.findFirst({
      where: { id: versionId, schoolId, documentId: id },
    });
    if (!version) throw new AppError('VERSION_NOT_FOUND', 'Versi dokumen tidak ditemukan.', 404);
    return success(version);
  });

  app.post('/documents/:id/versions/:versionId/restore', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; versionId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: versionId } = uuidParamSchema.parse({ id: params.versionId });
    const body = restoreDocumentVersionSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id);
    ensureEditable(document);
    assertDocumentRevision(document, body.revision);
    const version = await prisma.documentVersion.findFirst({
      where: { id: versionId, schoolId, documentId: id },
    });
    if (!version) throw new AppError('VERSION_NOT_FOUND', 'Versi dokumen tidak ditemukan.', 404);

    const restored = await prisma.$transaction(async (tx) => {
      const snapshotNumber = await nextDocumentVersionNumber(id, tx as any);
      await tx.documentVersion.create({
        data: {
          ...documentVersionSnapshot(document, snapshotNumber, 'Snapshot sebelum restore versi.'),
          createdById: request.auth?.userId ?? null,
        },
      });
      const updateResult = await tx.curriculumDocument.updateMany({
        where: { id, schoolId, revision: document.revision },
        data: {
          title: version.title,
          content: version.content as any,
          ...incrementRevision(document),
          updatedById: request.auth?.userId ?? null,
        },
      });
      if (updateResult.count !== 1) {
        throw new AppError('DOCUMENT_REVISION_CONFLICT', 'Revision dokumen sudah berubah.', 409);
      }
      const updated = await tx.curriculumDocument.findFirst({ where: { id, schoolId } });
      await auditLog(
        request,
        'VERSION_RESTORE',
        'CurriculumDocument',
        id,
        { restoredVersionId: version.id, restoredVersionNumber: version.versionNumber },
        tx as any,
      );
      return updated;
    });

    return success(restored);
  });

  app.post('/documents/:id/comments', commentGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = createDocumentCommentSchema.parse(request.body);
    await getDocument(schoolId, id, true);
    if (body.parentId) {
      const parent = await prisma.documentComment.findFirst({
        where: { id: body.parentId, documentId: id, deletedAt: null },
      });
      if (!parent) throw new AppError('COMMENT_NOT_FOUND', 'Komentar induk tidak ditemukan.', 404);
    }
    const comment = await prisma.$transaction(async (tx) => {
      const created = await tx.documentComment.create({
        data: {
          documentId: id,
          parentId: body.parentId ?? null,
          authorId: request.auth?.userId ?? null,
          content: body.content,
          sectionKey: body.sectionKey,
        },
      });
      await auditLog(
        request,
        'COMMENT_CREATE',
        'DocumentComment',
        created.id,
        { documentId: id, parentId: body.parentId ?? null, sectionKey: body.sectionKey },
        tx as any,
      );
      return created;
    });
    return reply.status(201).send(success(comment));
  });

  app.get('/documents/:id/comments', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.documentComment.findMany({
        where: { documentId: id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
    );
  });

  app.patch('/documents/:id/comments/:commentId', commentGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; commentId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: commentId } = uuidParamSchema.parse({ id: params.commentId });
    const body = updateDocumentCommentSchema.parse(request.body);
    await getDocument(schoolId, id, true);
    const comment = await prisma.documentComment.findFirst({
      where: { id: commentId, documentId: id, deletedAt: null },
    });
    if (!comment) throw new AppError('COMMENT_NOT_FOUND', 'Komentar tidak ditemukan.', 404);
    if (comment.authorId !== request.auth?.userId) throw forbidden('Komentar hanya dapat diedit author.');
    if (comment.isResolved) throw conflict('Komentar resolved tidak dapat diedit.');
    return success(
      await prisma.documentComment.update({
        where: { id: commentId },
        data: {
          ...(body.content ? { content: body.content } : {}),
          ...(body.sectionKey !== undefined ? { sectionKey: body.sectionKey } : {}),
        },
      }),
    );
  });

  app.delete('/documents/:id/comments/:commentId', commentGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; commentId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: commentId } = uuidParamSchema.parse({ id: params.commentId });
    await getDocument(schoolId, id, true);
    const comment = await prisma.documentComment.findFirst({
      where: { id: commentId, documentId: id, deletedAt: null },
    });
    if (!comment) throw new AppError('COMMENT_NOT_FOUND', 'Komentar tidak ditemukan.', 404);
    if (comment.authorId !== request.auth?.userId && !hasRole(request, documentReviewRoles)) {
      throw forbidden('Komentar hanya dapat dihapus author atau reviewer.');
    }
    const deleted = await prisma.$transaction(async (tx) => {
      const updated = await tx.documentComment.update({
        where: { id: commentId },
        data: { deletedAt: new Date() },
      });
      await auditLog(request, 'DELETE', 'DocumentComment', commentId, { documentId: id }, tx as any);
      return updated;
    });
    return success(deleted);
  });

  app.post('/documents/:id/comments/:commentId/resolve', reviewGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; commentId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: commentId } = uuidParamSchema.parse({ id: params.commentId });
    await getDocument(schoolId, id, true);
    const comment = await prisma.documentComment.findFirst({
      where: { id: commentId, documentId: id, deletedAt: null },
    });
    if (!comment) throw new AppError('COMMENT_NOT_FOUND', 'Komentar tidak ditemukan.', 404);
    const resolved = await prisma.$transaction(async (tx) => {
      const updated = await tx.documentComment.update({
        where: { id: commentId },
        data: {
          isResolved: true,
          resolvedById: request.auth?.userId ?? null,
          resolvedAt: new Date(),
        },
      });
      await auditLog(
        request,
        'COMMENT_RESOLVE',
        'DocumentComment',
        commentId,
        { documentId: id },
        tx as any,
      );
      return updated;
    });
    return success(resolved);
  });

  app.post('/documents/:id/comments/:commentId/reopen', reviewGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; commentId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: commentId } = uuidParamSchema.parse({ id: params.commentId });
    await getDocument(schoolId, id, true);
    const comment = await prisma.documentComment.findFirst({
      where: { id: commentId, documentId: id, deletedAt: null },
    });
    if (!comment) throw new AppError('COMMENT_NOT_FOUND', 'Komentar tidak ditemukan.', 404);
    const reopened = await prisma.$transaction(async (tx) => {
      const updated = await tx.documentComment.update({
        where: { id: commentId },
        data: { isResolved: false, resolvedById: null, resolvedAt: null },
      });
      await auditLog(
        request,
        'COMMENT_REOPEN',
        'DocumentComment',
        commentId,
        { documentId: id },
        tx as any,
      );
      return updated;
    });
    return success(reopened);
  });

  app.post('/documents/:id/attachments', attachmentUploadGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id);
    const body = createAttachmentSchema.parse(request.body);
    await assertFeatureEnabled(schoolId, 'FILE_UPLOAD');
    const content = decodeBase64File(body.contentBase64);
    await assertStorageAvailable(schoolId, content.length);
    const stored = await saveLocalFile({
      schoolId,
      documentId: id,
      originalName: body.originalName,
      mimeType: body.mimeType,
      content,
    });
    const attachment = await prisma.$transaction(async (tx) => {
      const created = await tx.fileAttachment.create({
        data: {
          schoolId,
          documentId: id,
          uploadedById: request.auth?.userId ?? null,
          originalName: sanitizeDownloadFileName(body.originalName),
          storedName: stored.storedName,
          storageProvider: stored.storageProvider,
          storageKey: stored.storageKey,
          mimeType: body.mimeType,
          sizeBytes: stored.sizeBytes,
          checksum: stored.checksum,
          category: body.category,
        },
      });
      await auditLog(
        request,
        'FILE_UPLOAD',
        'FileAttachment',
        created.id,
        {
          documentId: id,
          originalName: created.originalName,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          category: created.category,
          checksum: created.checksum,
        },
        tx as any,
      );
      return created;
    });
    return reply.status(201).send(success(attachment));
  });

  app.get('/documents/:id/attachments', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.fileAttachment.findMany({
        where: { schoolId, documentId: id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  app.get('/attachments/:id', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    return success(await getAttachment(schoolId, id));
  });

  app.get('/attachments/:id/download', readGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const attachment = await getAttachment(schoolId, id);
    const content = await readLocalFile(attachment.storageKey, attachment.checksum);
    return reply
      .header('content-type', attachment.mimeType)
      .header('content-length', content.length)
      .header(
        'content-disposition',
        `attachment; filename="${sanitizeDownloadFileName(attachment.originalName)}"`,
      )
      .send(content);
  });

  app.delete('/attachments/:id', attachmentDeleteGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const attachment = await getAttachment(schoolId, id);
    await quarantineLocalFile(attachment.storageKey);
    let deleted;
    try {
      deleted = await prisma.$transaction(async (tx) => {
        const updated = await tx.fileAttachment.update({
          where: { id },
          data: { deletedAt: new Date() },
        });
        await auditLog(
          request,
          'FILE_DELETE',
          'FileAttachment',
          id,
          { documentId: attachment.documentId, category: attachment.category },
          tx as any,
        );
        return updated;
      });
    } catch (error) {
      await restoreQuarantinedLocalFile(attachment.storageKey);
      throw error;
    }
    return success(deleted);
  });

  app.patch('/attachments/:id/restore', attachmentDeleteGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const attachment = await getAttachment(schoolId, id, true);
    if (!attachment.deletedAt) return success(attachment);
    await restoreQuarantinedLocalFile(attachment.storageKey);
    let restored;
    try {
      restored = await prisma.$transaction(async (tx) => {
        const updated = await tx.fileAttachment.update({
          where: { id },
          data: { deletedAt: null },
        });
        await auditLog(
          request,
          'RESTORE',
          'FileAttachment',
          id,
          { documentId: attachment.documentId },
          tx as any,
        );
        return updated;
      });
    } catch (error) {
      await quarantineLocalFile(attachment.storageKey);
      throw error;
    }
    return success(restored);
  });

  app.post('/documents/:id/files', writeGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id);
    const body = fileMetadataSchema.parse(request.body);
    await assertFeatureEnabled(schoolId, 'FILE_UPLOAD');
    await assertStorageAvailable(schoolId, body.sizeBytes);
    const file = await prisma.$transaction(async (tx) => {
      const duplicate = await tx.documentFile.findFirst({
        where: { schoolId, storageKey: body.storageKey, deletedAt: null },
      });
      if (duplicate) throw conflict('Storage key file sudah digunakan pada tenant aktif.');
      const created = await tx.documentFile.create({
        data: {
          ...body,
          schoolId,
          documentId: id,
          uploadedById: request.auth?.userId ?? null,
        },
      });
      await auditLog(
        request,
        'DOCUMENT_FILE_ATTACHED',
        'DocumentFile',
        created.id,
        {
          documentId: id,
          fileName: body.fileName,
          mimeType: body.mimeType,
          sizeBytes: body.sizeBytes,
        },
        tx as any,
      );
      await recordUsage(
        {
          schoolId,
          userId: request.auth?.userId ?? null,
          category: 'STORAGE',
          feature: 'DOCUMENT_FILE',
          units: created.sizeBytes,
          direction: 'DEBIT',
          referenceType: 'DocumentFile',
          referenceId: created.id,
          idempotencyKey: `storage:document-file:${created.id}`,
        },
        tx as any,
      );
      await recordUsage(
        {
          schoolId,
          userId: request.auth?.userId ?? null,
          category: 'STORAGE',
          feature: 'FILE_UPLOAD',
          units: created.sizeBytes,
          direction: 'DEBIT',
          referenceType: 'FileAttachment',
          referenceId: created.id,
          idempotencyKey: `storage:file:${created.id}`,
        },
        tx as any,
      );
      return created;
    });
    return reply.status(201).send(success(file));
  });

  app.get('/documents/:id/files', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.documentFile.findMany({
        where: { schoolId, documentId: id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  app.delete('/documents/:id/files/:fileId', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; fileId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: fileId } = uuidParamSchema.parse({ id: params.fileId });
    await getDocument(schoolId, id);
    const file = await prisma.documentFile.findFirst({
      where: { id: fileId, schoolId, documentId: id, deletedAt: null },
    });
    if (!file) throw notFound('File dokumen tidak ditemukan.');
    const updated = await prisma.$transaction(async (tx) => {
      const deleted = await tx.documentFile.update({
        where: { id: fileId },
        data: { deletedAt: new Date() },
      });
      await auditLog(
        request,
        'DOCUMENT_FILE_DELETED',
        'DocumentFile',
        fileId,
        { documentId: id },
        tx as any,
      );
      return deleted;
    });
    return success(updated);
  });

  app.post('/documents/:id/exports', exportGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = exportDocumentSchema.parse(request.body ?? {});
    const document = await getDocumentForExport(schoolId, id);
    const job = await prisma.exportJob.create({
      data: {
        schoolId,
        documentId: id,
        requestedById: request.auth?.userId ?? null,
        format: body.format,
        status: 'QUEUED',
      },
    });
    await prisma.exportJob.update({
      where: { id: job.id },
      data: { status: 'PROCESSING', startedAt: new Date() },
    });
    let stored: Awaited<ReturnType<typeof saveLocalFile>> | null = null;
    try {
      if (body.format === 'PDF') await assertFeatureEnabled(schoolId, 'EXPORT_PDF');
      if (body.format === 'DOCX') await assertFeatureEnabled(schoolId, 'EXPORT_DOCX');
      const rendered = renderDocumentExport(document, body.format);
      await assertStorageAvailable(schoolId, rendered.content.length);
      const fileName = safeExportFileName(document, rendered.extension);
      stored = await saveLocalFile({
        schoolId,
        documentId: id,
        originalName: fileName,
        mimeType: rendered.mimeType,
        content: rendered.content,
        allowedMimeTypes: [
          'application/json',
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
      });
      const storedFile = stored;
      const exported = await prisma.$transaction(async (tx) => {
        const attachment = await tx.fileAttachment.create({
          data: {
            schoolId,
            documentId: id,
            uploadedById: request.auth?.userId ?? null,
            originalName: fileName,
            storedName: storedFile.storedName,
            storageProvider: storedFile.storageProvider,
            storageKey: storedFile.storageKey,
            mimeType: rendered.mimeType,
            sizeBytes: storedFile.sizeBytes,
            checksum: storedFile.checksum,
            category: 'EXPORT',
          },
        });
        const completedResult = await tx.exportJob.updateMany({
          where: { id: job.id, schoolId, status: 'PROCESSING' },
          data: {
            status: 'COMPLETED',
            fileAttachmentId: attachment.id,
            completedAt: new Date(),
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
        });
        if (completedResult.count !== 1) {
          throw new AppError('EXPORT_FAILED', 'Export gagal diproses.', 500);
        }
        const created = await tx.exportJob.findFirst({ where: { id: job.id, schoolId } });
        await auditLog(
          request,
          'EXPORT_CREATE',
          'ExportJob',
          job.id,
          { documentId: id, format: body.format, fileAttachmentId: attachment.id },
          tx as any,
        );
        await recordUsage(
          {
            schoolId,
            userId: request.auth?.userId ?? null,
            category: 'STORAGE',
            feature: 'EXPORT_FILE',
            units: attachment.sizeBytes,
            direction: 'DEBIT',
            referenceType: 'ExportJob',
            referenceId: job.id,
            idempotencyKey: `storage:export:${job.id}`,
          },
          tx as any,
        );
        await recordUsage(
          {
            schoolId,
            userId: request.auth?.userId ?? null,
            category: 'EXPORT',
            feature: body.format,
            units: 1,
            direction: 'DEBIT',
            referenceType: 'ExportJob',
            referenceId: job.id,
            idempotencyKey: `export:${job.id}`,
          },
          tx as any,
        );
        return created;
      });
      return reply.status(201).send(success(exported));
    } catch (error) {
      if (stored?.storageKey) await purgeLocalFile(stored.storageKey);
      await prisma.exportJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          errorMessage: 'Export gagal diproses.',
          completedAt: new Date(),
        },
      });
      if (error instanceof AppError) throw error;
      throw new AppError('EXPORT_FAILED', 'Export gagal diproses.', 500);
    }
  });

  app.get('/documents/:id/exports', exportGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.exportJob.findMany({
        where: { schoolId, documentId: id },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  app.get('/exports/:id', exportGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    return success(await getExportJob(schoolId, id));
  });

  app.get('/exports/:id/download', exportGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const job = await getExportJob(schoolId, id);
    if (job.status === 'FAILED') throw new AppError('EXPORT_FAILED', 'Export gagal.', 500);
    if (
      job.status !== 'COMPLETED' ||
      !job.fileAttachment ||
      (job.expiresAt && job.expiresAt.getTime() <= Date.now())
    ) {
      throw new AppError('EXPORT_NOT_READY', 'Export belum siap diunduh.', 409);
    }
    const content = await readLocalFile(job.fileAttachment.storageKey, job.fileAttachment.checksum);
    await auditLog(
      request,
      'EXPORT_DOWNLOAD',
      'ExportJob',
      id,
      { documentId: job.documentId, format: job.format },
    );
    return reply
      .header('content-type', job.fileAttachment.mimeType)
      .header('content-length', content.length)
      .header(
        'content-disposition',
        `attachment; filename="${sanitizeDownloadFileName(job.fileAttachment.originalName)}"`,
      )
      .send(content);
  });

  app.delete('/exports/:id', exportGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const job = await getExportJob(schoolId, id);
    if (job.fileAttachment?.storageKey) await quarantineLocalFile(job.fileAttachment.storageKey);
    let expired;
    try {
      expired = await prisma.$transaction(async (tx) => {
        const updated = await tx.exportJob.update({
          where: { id },
          data: { status: 'EXPIRED' },
        });
        if (job.fileAttachmentId) {
          await tx.fileAttachment.update({
            where: { id: job.fileAttachmentId },
            data: { deletedAt: new Date() },
          });
        }
        await auditLog(
          request,
          'DELETE',
          'ExportJob',
          id,
          { documentId: job.documentId, format: job.format },
          tx as any,
        );
        return updated;
      });
    } catch (error) {
      if (job.fileAttachment?.storageKey) {
        await restoreQuarantinedLocalFile(job.fileAttachment.storageKey);
      }
      throw error;
    }
    return success(expired);
  });

  app.get('/audit-logs', auditGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const query = auditLogQuerySchema.parse(request.query);
    const where = {
      schoolId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            createdAt: {
              ...(query.dateFrom ? { gte: query.dateFrom } : {}),
              ...(query.dateTo ? { lte: query.dateTo } : {}),
            },
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: query.sortOrder },
      }),
      prisma.auditLog.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/audit-logs/:id', auditGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const audit = await prisma.auditLog.findFirst({ where: { id, schoolId } });
    if (!audit) throw notFound('Audit log tidak ditemukan.');
    return success(audit);
  });

  app.post('/documents/:id/archive', archiveGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    const document = await getDocument(schoolId, id);
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await changeStatus(
        document,
        'ARCHIVED',
        request.auth?.userId,
        body.reason,
        tx as any,
        body.revision,
      );
      await auditLog(
        request,
        'ARCHIVE',
        'CurriculumDocument',
        id,
        { fromStatus: document.status, toStatus: 'ARCHIVED' },
        tx as any,
      );
      return changed;
    });
    return success(updated);
  });

  app.get('/documents/:id/sources', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.documentRelation.findMany({
        where: { targetDocumentId: id },
        orderBy: { sequence: 'asc' },
      }),
    );
  });

  app.get('/documents/:id/children', readGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getDocument(schoolId, id, true);
    return success(
      await prisma.documentRelation.findMany({
        where: { sourceDocumentId: id },
        orderBy: { sequence: 'asc' },
      }),
    );
  });

  app.post('/documents/:id/relations', writeGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const target = await getDocument(schoolId, id);
    ensureEditable(target);
    const body = createRelationSchema.parse(request.body);
    const source = await getDocument(schoolId, body.sourceDocumentId);
    ensureRelationCompatible(source, target);
    const sequence =
      body.sequence ??
      (await prisma.documentRelation.count({ where: { targetDocumentId: id } })) + 1;
    const relation = await prisma.documentRelation.create({
      data: {
        sourceDocumentId: source.id,
        targetDocumentId: target.id,
        relationType: body.relationType,
        sequence,
      },
    });
    return reply.status(201).send(success(relation));
  });

  app.patch('/documents/:id/relations/reorder', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const target = await getDocument(schoolId, id);
    ensureEditable(target);
    const body = reorderRelationsSchema.parse(request.body);
    await prisma.$transaction(async (tx) => {
      for (const item of body.relations) {
        const relation = await tx.documentRelation.findFirst({
          where: { id: item.relationId, targetDocumentId: id },
        });
        if (!relation) throw notFound('Relasi dokumen tidak ditemukan.');
        await tx.documentRelation.update({
          where: { id: item.relationId },
          data: { sequence: item.sequence },
        });
      }
    });
    return success({ reordered: body.relations.length });
  });

  app.delete('/documents/:id/relations/:relationId', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const params = request.params as { id: string; relationId: string };
    const { id } = uuidParamSchema.parse({ id: params.id });
    const { id: relationId } = uuidParamSchema.parse({ id: params.relationId });
    const target = await getDocument(schoolId, id);
    ensureEditable(target);
    const relation = await prisma.documentRelation.findFirst({
      where: { id: relationId, targetDocumentId: id },
    });
    if (!relation) throw notFound('Relasi dokumen tidak ditemukan.');
    await ensureRelationDeleteKeepsWorkflow(target, relationId);
    await prisma.documentRelation.delete({ where: { id: relationId } });
    return success({ id: relationId, deleted: true });
  });
};
