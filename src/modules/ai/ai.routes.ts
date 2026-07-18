import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { AppError, conflict, forbidden, notFound, validationError } from '../../common/errors/app-error.js';
import { uuidParamSchema } from '../../common/schemas/common.schemas.js';
import {
  aiJobQuerySchema,
  applyAiGenerationSchema,
  createAiGenerationSchema,
  createPromptTemplateSchema,
  documentAiActionSchema,
  generateImageSchema,
  generateNewsSchema,
  promptTemplateQuerySchema,
  transcribeAudioSchema,
  updatePromptTemplateSchema,
} from '../../common/schemas/phase5.schemas.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import { getActiveSchoolId, requireAuth, requireTenantRole } from '../auth/auth.guard.js';
import { tenantReadRoles } from '../auth/roles.js';
import { assertFeatureEnabled } from '../billing/feature-gate.js';
import { assertAiUnitsAvailable, recordAiDebit } from '../billing/usage.js';
import { createInternalNotification } from '../notifications/service.js';
import { aiProvider, educationalOutputSchema, mockImageOutput, type AiProviderResult } from './providers.js';

const aiUseRoles = ['OWNER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'TEACHER', 'OPERATOR'] as any[];
const aiManageRoles = ['OWNER', 'SCHOOL_ADMIN'] as any[];
const aiReadGuard = requireTenantRole(tenantReadRoles);
const aiUseGuard = requireTenantRole(aiUseRoles);
const aiManageGuard = requireTenantRole(aiManageRoles);

const sensitiveKeyPattern = /password|token|secret|authorization|cookie|credential|api[_-]?key|raw/i;

const safeMetadata = (metadata: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(metadata).filter(([key]) => !sensitiveKeyPattern.test(key)));

const auditLog = (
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
      metadata: safeMetadata(metadata) as any,
      ipAddress: request.ip?.slice(0, 64),
      userAgent: request.headers['user-agent']?.slice(0, 255),
      requestId: request.id,
    },
  });

const ensurePromptPermission = (request: FastifyRequest, manage = false) => {
  if (request.auth?.systemRole === 'SUPER_ADMIN') return;
  const roles = manage ? aiManageRoles : tenantReadRoles;
  if (!request.auth?.schoolRole || !roles.includes(request.auth.schoolRole as any)) throw forbidden();
};

const decodeBase64 = (value: string) => {
  const buffer = Buffer.from(value, 'base64');
  if (!buffer.length) throw validationError('contentBase64 tidak valid.');
  return buffer;
};

const featurePrompt = (feature: string, input: Record<string, unknown>) =>
  `Feature ${feature}. Input: ${JSON.stringify(input)}`;

const getTenantDocument = async (schoolId: string, documentId?: string) => {
  if (!documentId) return null;
  const document = await prisma.curriculumDocument.findFirst({
    where: { id: documentId, schoolId, deletedAt: null },
  });
  if (!document) throw notFound('Dokumen tenant aktif tidak ditemukan.');
  return document;
};

const getTemplate = async (feature: string, promptTemplateId?: string) => {
  if (promptTemplateId) {
    const template = await prisma.aiPromptTemplate.findFirst({
      where: { id: promptTemplateId, feature: feature as any, deletedAt: null },
    });
    if (!template) throw notFound('Prompt template tidak ditemukan.');
    return template;
  }
  return prisma.aiPromptTemplate.findFirst({
    where: { feature: feature as any, isActive: true, deletedAt: null },
    orderBy: { version: 'desc' },
  });
};

const failJob = async (
  jobId: string,
  schoolId: string,
  userId: string | null | undefined,
  error: unknown,
  statusCode = 500,
) => {
  const message = error instanceof AppError ? error.message : 'AI job gagal diproses.';
  await prisma.aiGenerationJob.update({
    where: { id: jobId },
    data: { status: 'FAILED', errorMessage: message, completedAt: new Date() },
  });
  await createInternalNotification({
    schoolId,
    recipientUserId: userId ?? null,
    type: 'AI_JOB_FAILED',
    title: 'AI job gagal',
    body: message,
    actionUrl: `/ai/generations/${jobId}`,
    metadata: { jobId },
  });
  throw error instanceof AppError ? error : new AppError('AI_JOB_FAILED', message, statusCode);
};

const completeJob = async (
  request: FastifyRequest,
  job: any,
  result: AiProviderResult,
  idempotencyKey: string,
) =>
  prisma.$transaction(async (tx) => {
    await recordAiDebit(
      job.schoolId,
      request.auth?.userId,
      job.requestType,
      result.usageUnits,
      job.id,
      `ai-debit:${idempotencyKey}`,
      tx as any,
    );
    const updated = await tx.aiGenerationJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        provider: result.provider,
        model: result.model,
        externalRequestId: result.externalRequestId,
        output: result.output as any,
        usageUnits: result.usageUnits,
        completedAt: new Date(),
      },
    });
    await createInternalNotification(
      {
        schoolId: job.schoolId,
        recipientUserId: request.auth?.userId ?? null,
        type: 'AI_JOB_COMPLETED',
        title: 'AI job selesai',
        body: `${job.requestType} selesai diproses.`,
        actionUrl: `/ai/generations/${job.id}`,
        metadata: { jobId: job.id, feature: job.requestType },
      },
      tx as any,
    );
    await auditLog(
      request,
      'AI_GENERATION_COMPLETED',
      'AiGenerationJob',
      job.id,
      { feature: job.requestType, usageUnits: result.usageUnits },
      tx as any,
    );
    return updated;
  });

const createGeneration = async (
  request: FastifyRequest,
  reply: any,
  payload: {
    feature: string;
    documentId?: string;
    promptTemplateId?: string;
    input: Record<string, unknown>;
    idempotencyKey?: string;
  },
) => {
  const schoolId = getActiveSchoolId(request);
  await assertFeatureEnabled(schoolId, 'AI_GENERATION');
  const document = await getTenantDocument(schoolId, payload.documentId);
  const idempotencyKey =
    payload.idempotencyKey ??
    request.headers['idempotency-key']?.toString() ??
    randomUUID();
  const existing = await prisma.aiGenerationJob.findFirst({
    where: { schoolId, idempotencyKey },
  });
  if (existing) return reply.status(existing.status === 'COMPLETED' ? 200 : 202).send(success(existing));

  const template = await getTemplate(payload.feature, payload.promptTemplateId);
  const systemPrompt =
    template?.systemPrompt ?? 'Anda adalah asisten AI kurikulum RetraLabs Edu.';
  const userPrompt = template?.userPromptTemplate ?? featurePrompt(payload.feature, payload.input);
  const providerInput = {
    feature: payload.feature as any,
    systemPrompt,
    userPrompt,
    input: {
      ...payload.input,
      ...(document
        ? {
            document: {
              id: document.id,
              title: document.title,
              type: document.documentType,
              status: document.status,
              content: document.content,
            },
          }
        : {}),
    },
  };
  const estimate = await aiProvider.estimateUsage(providerInput);
  await assertAiUnitsAvailable(schoolId, estimate.units);
  const job = await prisma.aiGenerationJob.create({
    data: {
      schoolId,
      requestedById: request.auth?.userId ?? null,
      documentId: document?.id ?? null,
      promptTemplateId: template?.id ?? null,
      requestType: payload.feature as any,
      status: 'PROCESSING',
      prompt: userPrompt,
      input: providerInput.input as any,
      quotaUsageType: 'AI_UNIT',
      quotaAmount: estimate.units,
      usageUnits: estimate.units,
      idempotencyKey,
      startedAt: new Date(),
    },
  });

  try {
    let result: AiProviderResult;
    if (payload.feature === 'IMAGE_GENERATION') {
      result = {
        provider: 'MOCK',
        model: 'mock-edu-v1',
        externalRequestId: `mock_image_${job.id}`,
        output: educationalOutputSchema.parse(
          mockImageOutput(String(payload.input.prompt ?? ''), String(payload.input.aspectRatio ?? '16:9')),
        ),
        usageUnits: estimate.units,
      };
    } else {
      result = await aiProvider.generateStructuredObject(providerInput, educationalOutputSchema);
    }
    result.output = educationalOutputSchema.parse(result.output);
    const completed = await completeJob(request, job, result, idempotencyKey);
    return reply.status(201).send(success(completed));
  } catch (error) {
    if (error instanceof ZodError) {
      await failJob(
        job.id,
        schoolId,
        request.auth?.userId,
        new AppError('AI_INVALID_STRUCTURED_OUTPUT', 'Output terstruktur AI tidak valid.', 502),
        502,
      );
    }
    await failJob(job.id, schoolId, request.auth?.userId, error);
  }
};

export const aiRoutes = async (app: FastifyInstance) => {
  app.get('/ai/provider/health', requireAuth, async () => success(await aiProvider.healthCheck()));

  app.post('/ai/generations', aiUseGuard, async (request, reply) => {
    const body = createAiGenerationSchema.parse(request.body);
    return createGeneration(request, reply, body);
  });

  const listJobs = async (request: FastifyRequest) => {
    const schoolId = getActiveSchoolId(request);
    const query = aiJobQuerySchema.parse(request.query);
    const requestType = query.feature ?? query.requestType;
    const where = {
      schoolId,
      ...(requestType ? { requestType } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.aiGenerationJob.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.aiGenerationJob.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  };

  app.get('/ai/generations', aiReadGuard, listJobs);
  app.get('/ai/jobs', aiReadGuard, listJobs);

  const getJob = async (request: FastifyRequest) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const job = await prisma.aiGenerationJob.findFirst({ where: { id, schoolId } });
    if (!job) throw notFound('AI generation tidak ditemukan.');
    return success(job);
  };

  app.get('/ai/generations/:id', aiReadGuard, getJob);
  app.get('/ai/jobs/:id', aiReadGuard, getJob);

  app.post('/ai/generations/:id/cancel', aiManageGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const job = await prisma.aiGenerationJob.findFirst({ where: { id, schoolId } });
    if (!job) throw notFound('AI generation tidak ditemukan.');
    if (!['QUEUED', 'PROCESSING'].includes(job.status)) {
      throw conflict('AI generation tidak dapat dibatalkan pada status saat ini.');
    }
    const updated = await prisma.aiGenerationJob.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), completedAt: new Date() },
    });
    await auditLog(request, 'AI_GENERATION_CANCELLED', 'AiGenerationJob', id);
    return success(updated);
  });

  app.post('/ai/generations/:id/apply', aiUseGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const body = applyAiGenerationSchema.parse(request.body);
    const job = await prisma.aiGenerationJob.findFirst({ where: { id, schoolId } });
    if (!job) throw notFound('AI generation tidak ditemukan.');
    if (job.status !== 'COMPLETED') throw conflict('Hanya AI generation COMPLETED yang dapat diterapkan.');
    if (!job.documentId) throw validationError('AI generation tidak terkait dokumen.');
    const document = await getTenantDocument(schoolId, job.documentId);
    if (!document) throw notFound('Dokumen tenant aktif tidak ditemukan.');
    if (document.status === 'APPROVED') {
      throw new AppError('AI_APPLY_APPROVED_DOCUMENT_DENIED', 'Hasil AI tidak boleh menimpa dokumen APPROVED.', 409);
    }
    if (document.revision !== body.revision) {
      throw new AppError('DOCUMENT_REVISION_CONFLICT', 'Revision dokumen sudah berubah.', 409);
    }
    const output = (job.output && typeof job.output === 'object' ? job.output : {}) as any;
    const content = output.content && typeof output.content === 'object' ? output.content : output;
    const result = await prisma.$transaction(async (tx) => {
      const updatedDocument = await tx.curriculumDocument.update({
        where: { id: document.id },
        data: {
          content: content as any,
          revision: document.revision + 1,
          updatedById: request.auth?.userId ?? null,
        },
      });
      const updatedJob = await tx.aiGenerationJob.update({
        where: { id },
        data: { status: 'APPLIED', appliedAt: new Date(), appliedById: request.auth?.userId ?? null },
      });
      await auditLog(
        request,
        'AI_GENERATION_APPLIED',
        'AiGenerationJob',
        id,
        { documentId: document.id, fromRevision: document.revision, toRevision: document.revision + 1 },
        tx as any,
      );
      return { job: updatedJob, document: updatedDocument };
    });
    return success(result);
  });

  app.post('/documents/:id/ai/improve', aiUseGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getTenantDocument(schoolId, id);
    const body = documentAiActionSchema.parse(request.body ?? {});
    return createGeneration(request, reply, {
      feature: 'IMPROVE_DOCUMENT',
      documentId: id,
      input: { instruction: body.instruction },
      idempotencyKey: body.idempotencyKey,
    });
  });

  app.post('/documents/:id/ai/summarize', aiUseGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getTenantDocument(schoolId, id);
    const body = documentAiActionSchema.parse(request.body ?? {});
    return createGeneration(request, reply, {
      feature: 'SUMMARIZE_DOCUMENT',
      documentId: id,
      input: { instruction: body.instruction },
      idempotencyKey: body.idempotencyKey,
    });
  });

  app.post('/documents/:id/ai/review-suggestions', aiUseGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    await getTenantDocument(schoolId, id);
    const body = documentAiActionSchema.parse(request.body ?? {});
    return createGeneration(request, reply, {
      feature: 'GENERATE_REVIEW_SUGGESTIONS',
      documentId: id,
      input: { instruction: body.instruction },
      idempotencyKey: body.idempotencyKey,
    });
  });

  app.post('/ai/prompt-templates', { preHandler: async (request, reply) => {
    await requireAuth.preHandler(request, reply);
    ensurePromptPermission(request, true);
  } }, async (request, reply) => {
    const body = createPromptTemplateSchema.parse(request.body);
    const template = await prisma.$transaction(async (tx) => {
      if (body.isActive) {
        await tx.aiPromptTemplate.updateMany({
          where: { code: body.code, feature: body.feature as any, deletedAt: null },
          data: { isActive: false },
        });
      }
      const created = await tx.aiPromptTemplate.create({ data: body as any });
      await auditLog(request, 'AI_PROMPT_TEMPLATE_CREATE', 'AiPromptTemplate', created.id, {
        code: created.code,
        feature: created.feature,
        version: created.version,
      }, tx as any);
      return created;
    });
    return reply.status(201).send(success(template));
  });

  app.get('/ai/prompt-templates', { preHandler: async (request, reply) => {
    await requireAuth.preHandler(request, reply);
    ensurePromptPermission(request);
  } }, async (request) => {
    const query = promptTemplateQuerySchema.parse(request.query);
    const where = {
      deletedAt: null,
      ...(query.code ? { code: query.code } : {}),
      ...(query.feature ? { feature: query.feature } : {}),
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
    };
    const [data, total] = await Promise.all([
      prisma.aiPromptTemplate.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ code: 'asc' }, { version: 'desc' }],
      }),
      prisma.aiPromptTemplate.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/ai/prompt-templates/:id', { preHandler: async (request, reply) => {
    await requireAuth.preHandler(request, reply);
    ensurePromptPermission(request);
  } }, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const template = await prisma.aiPromptTemplate.findFirst({ where: { id, deletedAt: null } });
    if (!template) throw notFound('Prompt template tidak ditemukan.');
    return success(template);
  });

  app.patch('/ai/prompt-templates/:id', { preHandler: async (request, reply) => {
    await requireAuth.preHandler(request, reply);
    ensurePromptPermission(request, true);
  } }, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await prisma.aiPromptTemplate.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw notFound('Prompt template tidak ditemukan.');
    const body = updatePromptTemplateSchema.parse(request.body);
    const updated = await prisma.aiPromptTemplate.update({ where: { id }, data: body as any });
    await auditLog(request, 'AI_PROMPT_TEMPLATE_UPDATE', 'AiPromptTemplate', id, { code: updated.code });
    return success(updated);
  });

  app.post('/ai/prompt-templates/:id/activate', { preHandler: async (request, reply) => {
    await requireAuth.preHandler(request, reply);
    ensurePromptPermission(request, true);
  } }, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const template = await prisma.aiPromptTemplate.findFirst({ where: { id, deletedAt: null } });
    if (!template) throw notFound('Prompt template tidak ditemukan.');
    const activated = await prisma.$transaction(async (tx) => {
      await tx.aiPromptTemplate.updateMany({
        where: { code: template.code, feature: template.feature, deletedAt: null },
        data: { isActive: false },
      });
      const updated = await tx.aiPromptTemplate.update({ where: { id }, data: { isActive: true } });
      await auditLog(request, 'AI_PROMPT_TEMPLATE_ACTIVATE', 'AiPromptTemplate', id, {
        code: template.code,
        feature: template.feature,
      }, tx as any);
      return updated;
    });
    return success(activated);
  });

  app.post('/ai/prompt-templates/:id/deactivate', { preHandler: async (request, reply) => {
    await requireAuth.preHandler(request, reply);
    ensurePromptPermission(request, true);
  } }, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const template = await prisma.aiPromptTemplate.findFirst({ where: { id, deletedAt: null } });
    if (!template) throw notFound('Prompt template tidak ditemukan.');
    const updated = await prisma.aiPromptTemplate.update({ where: { id }, data: { isActive: false } });
    await auditLog(request, 'AI_PROMPT_TEMPLATE_DEACTIVATE', 'AiPromptTemplate', id, { code: template.code });
    return success(updated);
  });

  app.post('/ai/news', aiUseGuard, async (request, reply) => {
    const body = generateNewsSchema.parse(request.body);
    return createGeneration(request, reply, {
      feature: 'NEWS_GENERATION',
      documentId: body.documentId,
      input: body,
    });
  });

  app.post('/ai/transcriptions', aiUseGuard, async (request, reply) => {
    const body = transcribeAudioSchema.parse(request.body);
    decodeBase64(body.contentBase64);
    return createGeneration(request, reply, {
      feature: 'AUDIO_TRANSCRIPTION',
      input: {
        fileName: body.fileName,
        mimeType: body.mimeType,
        audioDurationSeconds: body.audioDurationSeconds,
        language: body.language,
      },
    });
  });

  app.post('/ai/images', aiUseGuard, async (request, reply) => {
    const body = generateImageSchema.parse(request.body);
    return createGeneration(request, reply, {
      feature: 'IMAGE_GENERATION',
      input: body,
    });
  });
};
