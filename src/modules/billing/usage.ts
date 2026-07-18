import type { PrismaClient, UsageCategory, UsageDirection } from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../database/prisma.js';
import { getEffectiveSubscription } from './feature-gate.js';

type Delegate = PrismaClient | typeof prisma;

const directionMultiplier: Record<UsageDirection, number> = {
  DEBIT: 1,
  CREDIT: -1,
  ADJUSTMENT: 1,
};

const currentPeriod = (subscription: any | null) => {
  if (subscription) {
    return {
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
    };
  }
  const now = new Date();
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { periodStart, periodEnd };
};

const getUsageUsedForPeriod = async (
  schoolId: string,
  category: UsageCategory,
  feature: string | undefined,
  periodStart: Date,
  periodEnd: Date,
  delegate: Delegate = prisma,
) => {
  const rows = await delegate.usageLedger.findMany({
    where: {
      schoolId,
      category,
      ...(feature ? { feature } : {}),
      createdAt: { gte: periodStart, lt: periodEnd },
    },
  });
  return rows.reduce((total, row) => total + row.units * directionMultiplier[row.direction], 0);
};

export const getUsageUsed = async (
  schoolId: string,
  category: UsageCategory,
  feature: string | undefined,
  delegate: Delegate = prisma,
) => {
  const effective = await getEffectiveSubscription(schoolId, delegate);
  const { periodStart, periodEnd } = currentPeriod(effective.subscription);
  return getUsageUsedForPeriod(schoolId, category, feature, periodStart, periodEnd, delegate);
};

const usageBucket = (allocated: number, used: number, periodStart: Date, periodEnd: Date) => ({
  allocated,
  used,
  remaining: Math.max(allocated - used, 0),
  periodStart,
  periodEnd,
});

export const getUsageSummary = async (schoolId: string, delegate: Delegate = prisma) => {
  const effective = await getEffectiveSubscription(schoolId, delegate);
  const { periodStart, periodEnd } = currentPeriod(effective.subscription);
  const [aiUsed, storageUsed] = await Promise.all([
    getUsageUsedForPeriod(schoolId, 'AI', undefined, periodStart, periodEnd, delegate),
    getUsageUsedForPeriod(schoolId, 'STORAGE', undefined, periodStart, periodEnd, delegate),
  ]);
  const ai = usageBucket(Number(effective.plan.aiUnits ?? 0), aiUsed, periodStart, periodEnd);
  const storage = usageBucket(
    Number(effective.plan.storageBytes ?? 0),
    storageUsed,
    periodStart,
    periodEnd,
  );

  return {
    subscription: effective.subscription,
    plan: effective.plan,
    source: effective.source,
    periodStart,
    periodEnd,
    usage: {
      AI: ai,
      STORAGE: storage,
    },
    quotas: {
      AI_UNIT: ai,
    },
  };
};

export const assertAiUnitsAvailable = async (
  schoolId: string,
  units: number,
  delegate: Delegate = prisma,
) => {
  await (delegate as any)
    .$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`usage:${schoolId}:AI`}))`;
  const effective = await getEffectiveSubscription(schoolId, delegate);
  const used = await getUsageUsed(schoolId, 'AI', undefined, delegate);
  const limit = Number(effective.plan.aiUnits ?? 0);
  if (limit < used + units) {
    throw new AppError('AI_QUOTA_EXCEEDED', 'Kuota AI units tenant aktif tidak mencukupi.', 429);
  }
  return { effective, used, remaining: Math.max(limit - used, 0), limit };
};

export const assertStorageAvailable = async (
  schoolId: string,
  sizeBytes: number,
  delegate: Delegate = prisma,
) => {
  await (delegate as any)
    .$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`usage:${schoolId}:STORAGE`}))`;
  const effective = await getEffectiveSubscription(schoolId, delegate);
  const used = await getUsageUsed(schoolId, 'STORAGE', undefined, delegate);
  const limit = Number(effective.plan.storageBytes ?? 0);
  if (limit && limit < used + sizeBytes) {
    throw new AppError('PLAN_LIMIT_EXCEEDED', 'Kuota storage tenant aktif tidak mencukupi.', 409);
  }
};

export const recordUsage = async (
  data: {
    schoolId: string;
    userId?: string | null;
    subscriptionId?: string | null;
    category: UsageCategory;
    feature: string;
    units: number;
    direction: UsageDirection;
    referenceType: string;
    referenceId?: string | null;
    idempotencyKey: string;
    metadata?: Record<string, unknown>;
  },
  delegate: Delegate = prisma,
) => {
  const existing = await delegate.usageLedger.findFirst({
    where: { schoolId: data.schoolId, idempotencyKey: data.idempotencyKey },
  });
  if (existing) return existing;
  return delegate.usageLedger.create({
    data: {
      schoolId: data.schoolId,
      userId: data.userId ?? null,
      subscriptionId: data.subscriptionId ?? null,
      category: data.category,
      feature: data.feature,
      units: data.units,
      direction: data.direction,
      referenceType: data.referenceType,
      referenceId: data.referenceId ?? null,
      idempotencyKey: data.idempotencyKey,
      metadata: (data.metadata ?? {}) as any,
    },
  });
};

export const recordAiDebit = async (
  schoolId: string,
  userId: string | null | undefined,
  feature: string,
  units: number,
  referenceId: string,
  idempotencyKey: string,
  delegate: Delegate = prisma,
) => {
  const available = await assertAiUnitsAvailable(schoolId, units, delegate);
  return recordUsage(
    {
      schoolId,
      userId,
      subscriptionId: available.effective.subscription?.id ?? null,
      category: 'AI',
      feature,
      units,
      direction: 'DEBIT',
      referenceType: 'AiGenerationJob',
      referenceId,
      idempotencyKey,
    },
    delegate,
  );
};
