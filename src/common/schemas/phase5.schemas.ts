import { z } from 'zod';

const optionalText = z.string().trim().max(500).optional().nullable();
const positiveLimit = z.coerce.number().int().min(0).max(1_000_000_000);
const jsonObject = z.record(z.unknown()).default({});
const aiInputObject = z
  .record(z.unknown())
  .default({})
  .refine((value) => JSON.stringify(value).length <= 100_000, {
    message: 'Input AI terlalu besar.',
  });

export const aiFeatureSchema = z.enum([
  'CLEAN_TRANSCRIPT',
  'GENERATE_CP',
  'GENERATE_TP',
  'GENERATE_ATP',
  'GENERATE_PROTA',
  'GENERATE_PROSEM',
  'GENERATE_RPP',
  'GENERATE_MODUL',
  'GENERATE_KKTP',
  'GENERATE_ASSESSMENT',
  'IMPROVE_DOCUMENT',
  'SUMMARIZE_DOCUMENT',
  'GENERATE_REVIEW_SUGGESTIONS',
  'NEWS_GENERATION',
  'AUDIO_TRANSCRIPTION',
  'IMAGE_GENERATION',
]);

export const aiJobQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  feature: aiFeatureSchema.optional(),
  requestType: aiFeatureSchema.optional(),
  status: z.enum(['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED', 'APPLIED']).optional(),
});

export const createAiGenerationSchema = z.object({
  feature: aiFeatureSchema,
  documentId: z.string().uuid().optional(),
  promptTemplateId: z.string().uuid().optional(),
  input: aiInputObject,
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const documentAiActionSchema = z.object({
  instruction: z.string().trim().max(1200).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const applyAiGenerationSchema = z.object({
  revision: z.coerce.number().int().positive(),
});

export const promptTemplateQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  code: z.string().trim().optional(),
  feature: aiFeatureSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

export const createPromptTemplateSchema = z.object({
  code: z.string().trim().min(2).max(80).regex(/^[A-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(160),
  feature: aiFeatureSchema,
  version: z.coerce.number().int().positive(),
  systemPrompt: z.string().trim().min(10).max(20_000),
  userPromptTemplate: z.string().trim().min(5).max(20_000),
  outputSchema: jsonObject,
  isActive: z.boolean().default(false),
});

export const updatePromptTemplateSchema = createPromptTemplateSchema.partial();

export const subscriptionPlanQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().trim().optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  includeDeleted: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export const createSubscriptionPlanSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/),
  name: z.string().trim().min(2).max(120),
  description: optionalText,
  price: z.coerce.number().min(0),
  priceCents: z.coerce.number().int().min(0).optional(),
  currency: z.string().trim().length(3).default('IDR'),
  billingInterval: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
  maxUsers: z.coerce.number().int().positive().max(100_000).optional().nullable(),
  maxSchools: z.coerce.number().int().positive().max(100_000).optional().nullable(),
  aiUnits: positiveLimit,
  storageBytes: z.coerce.number().int().min(0),
  features: jsonObject,
  isActive: z.boolean().default(true),
  aiNewsQuota: positiveLimit.optional(),
  aiTranscriptionMinutesQuota: positiveLimit.optional(),
  aiImageQuota: positiveLimit.optional(),
});

export const updateSubscriptionPlanSchema = createSubscriptionPlanSchema.partial();

export const checkoutSubscriptionSchema = z.object({
  planId: z.string().uuid(),
  provider: z.enum(['MOCK', 'MANUAL']).default('MOCK'),
});

export const changePlanSchema = z.object({
  planId: z.string().uuid(),
});

export const cancellationSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const billingListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED']).optional(),
});

export const paymentWebhookSchema = z.object({
  eventId: z.string().trim().min(4).max(180),
  type: z.enum(['payment.paid', 'payment.failed', 'payment.expired', 'payment.cancelled']),
  invoiceNumber: z.string().trim().min(4).max(80),
  amount: z.coerce.number().min(0),
  currency: z.string().trim().length(3).default('IDR'),
  metadata: jsonObject.optional(),
});

export const usageLedgerQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  category: z.enum(['AI', 'STORAGE', 'EXPORT', 'USERS', 'DOCUMENTS']).optional(),
  feature: z.string().trim().optional(),
});

export const usageAdjustmentSchema = z.object({
  category: z.enum(['AI', 'STORAGE', 'EXPORT', 'USERS', 'DOCUMENTS']),
  feature: z.string().trim().min(1).max(120),
  units: z.coerce.number().int().min(0),
  direction: z.enum(['CREDIT', 'ADJUSTMENT']),
  idempotencyKey: z.string().trim().min(8).max(120),
  metadata: jsonObject,
});

export const notificationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(['UNREAD', 'READ', 'ARCHIVED']).optional(),
  type: z
    .enum([
      'DOCUMENT_REVIEW_REQUESTED',
      'DOCUMENT_APPROVED',
      'DOCUMENT_REVISION_REQUESTED',
      'COMMENT_CREATED',
      'SUBSCRIPTION_ACTIVATED',
      'SUBSCRIPTION_EXPIRING',
      'PAYMENT_PAID',
      'PAYMENT_FAILED',
      'AI_JOB_COMPLETED',
      'AI_JOB_FAILED',
      'QUOTA_LOW',
      'SYSTEM',
      'PAYMENT_PENDING',
      'QUOTA_EXHAUSTED',
      'SUBSCRIPTION_CHANGED',
    ])
    .optional(),
});

export const generateNewsSchema = z.object({
  topic: z.string().trim().min(5).max(220),
  angle: z.string().trim().max(220).optional(),
  sourceNotes: z.array(z.string().trim().min(1).max(1200)).max(20).default([]),
  quoteSource: z.string().trim().max(120).optional(),
  targetAudience: z.string().trim().max(120).optional(),
  documentId: z.string().uuid().optional(),
});

export const transcribeAudioSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/webm', 'audio/ogg']),
  audioDurationSeconds: z.coerce.number().int().positive().max(4 * 60 * 60),
  language: z.string().trim().min(2).max(12).default('id'),
  contentBase64: z.string().min(4).max(60 * 1024 * 1024),
});

export const generateImageSchema = z.object({
  prompt: z.string().trim().min(10).max(1200),
  aspectRatio: z.enum(['1:1', '4:3', '3:4', '16:9', '9:16']).default('16:9'),
  style: z.enum(['NEWSROOM', 'DOCUMENTARY', 'CINEMATIC_REALISTIC']).default('CINEMATIC_REALISTIC'),
});
