import type { FastifyInstance, FastifyRequest } from 'fastify';
import { conflict, notFound, validationError } from '../../common/errors/app-error.js';
import { uuidParamSchema } from '../../common/schemas/common.schemas.js';
import {
  createDocumentSchema,
  createRelationSchema,
  documentListQuerySchema,
  reorderRelationsSchema,
  transitionReasonSchema,
  updateDocumentSchema,
} from '../../common/schemas/document.schemas.js';
import { ensureSchool } from '../../common/utils/crud.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import { getActiveSchoolId, requireTenantRole } from '../auth/auth.guard.js';
import { tenantReadRoles, tenantWriteRoles } from '../auth/roles.js';

const documentReviewRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'SUPERVISOR'] as any[];
const documentApproveRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'] as any[];
const documentArchiveRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL'] as any[];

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
    throw conflict('Dokumen APPROVED tidak dapat diedit langsung.');
  if (document.status === 'ARCHIVED') throw conflict('Dokumen ARCHIVED bersifat read-only.');
};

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

  const updated = await prisma.curriculumDocument.update({
    where: { id: document.id },
    data: {
      status: toStatus as any,
      updatedById: userId ?? null,
      ...(toStatus === 'APPROVED' ? { approvedById: userId ?? null, approvedAt: new Date() } : {}),
    },
  });
  await prisma.documentStatusHistory.create({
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

export const documentRoutes = async (app: FastifyInstance) => {
  const readGuard = requireTenantRole(tenantReadRoles);
  const writeGuard = requireTenantRole(tenantWriteRoles);
  const reviewGuard = requireTenantRole(documentReviewRoles);
  const approveGuard = requireTenantRole(documentApproveRoles);
  const archiveGuard = requireTenantRole(documentArchiveRoles);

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
    const { updates } = await validateDocumentData(schoolId, parsed, existing);
    const next = { ...existing, ...updates };
    await ensureScheduleAvailable(schoolId, next, id);
    return success(
      await prisma.curriculumDocument.update({
        where: { id },
        data: { ...updates, updatedById: request.auth?.userId ?? null },
      }),
    );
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
    await getDocument(schoolId, id, true);
    return success(
      await prisma.curriculumDocument.update({
        where: { id },
        data: { deletedAt: null, updatedById: request.auth?.userId ?? null },
      }),
    );
  });

  app.post('/documents/:id/submit-review', writeGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    return success(
      await changeStatus(
        await getDocument(schoolId, id),
        'REVIEW',
        request.auth?.userId,
        body.reason,
      ),
    );
  });

  app.post('/documents/:id/request-revision', reviewGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    return success(
      await changeStatus(
        await getDocument(schoolId, id),
        'REVISION',
        request.auth?.userId,
        body.reason,
      ),
    );
  });

  app.post('/documents/:id/approve', approveGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    return success(
      await changeStatus(
        await getDocument(schoolId, id),
        'APPROVED',
        request.auth?.userId,
        body.reason,
      ),
    );
  });

  app.post('/documents/:id/archive', archiveGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = transitionReasonSchema.parse(request.body ?? {});
    return success(
      await changeStatus(
        await getDocument(schoolId, id),
        'ARCHIVED',
        request.auth?.userId,
        body.reason,
      ),
    );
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
