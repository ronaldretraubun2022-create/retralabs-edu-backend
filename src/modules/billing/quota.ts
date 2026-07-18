import type { PrismaClient, QuotaUsageType } from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../database/prisma.js';

type PrismaDelegate = PrismaClient | typeof prisma;

const quotaFieldByType: Record<QuotaUsageType, string> = {
  AI_UNIT: 'aiUnits',
  AI_NEWS: 'aiNewsQuota',
  AI_TRANSCRIPTION_MINUTE: 'aiTranscriptionMinutesQuota',
  AI_IMAGE: 'aiImageQuota',
};

export const getCurrentSubscription = async (schoolId: string, delegate: PrismaDelegate = prisma) => {
  const now = new Date();
  const subscription = await delegate.schoolSubscription.findFirst({
    where: {
      schoolId,
      status: { in: ['TRIALING', 'ACTIVE'] },
      currentPeriodStart: { lte: now },
      currentPeriodEnd: { gt: now },
    },
  });
  if (!subscription) return null;
  const plan = await delegate.subscriptionPlan.findFirst({
    where: { id: subscription.planId, status: 'ACTIVE', deletedAt: null },
  });
  if (!plan) return null;
  return { subscription, plan };
};

export const getQuotaSnapshot = async (schoolId: string, delegate: PrismaDelegate = prisma) => {
  const current = await getCurrentSubscription(schoolId, delegate);
  if (!current) {
    return {
      subscription: null,
      plan: null,
      quotas: {
        AI_UNIT: { limit: 0, used: 0, remaining: 0 },
        AI_NEWS: { limit: 0, used: 0, remaining: 0 },
        AI_TRANSCRIPTION_MINUTE: { limit: 0, used: 0, remaining: 0 },
        AI_IMAGE: { limit: 0, used: 0, remaining: 0 },
      },
    };
  }

  const rows = await delegate.quotaLedger.findMany({
    where: {
      schoolId,
      subscriptionId: current.subscription.id,
      periodStart: current.subscription.currentPeriodStart,
      periodEnd: current.subscription.currentPeriodEnd,
    },
  });

  const usedByType = rows.reduce<Record<QuotaUsageType, number>>(
    (acc, row) => {
      acc[row.usageType] += row.amount;
      return acc;
    },
    { AI_UNIT: 0, AI_NEWS: 0, AI_TRANSCRIPTION_MINUTE: 0, AI_IMAGE: 0 },
  );

  return {
    subscription: current.subscription,
    plan: current.plan,
    quotas: Object.fromEntries(
      (Object.keys(quotaFieldByType) as QuotaUsageType[]).map((type) => {
        const limit = Number((current.plan as any)[quotaFieldByType[type]] ?? 0);
        const used = usedByType[type] ?? 0;
        return [type, { limit, used, remaining: Math.max(limit - used, 0) }];
      }),
    ),
  };
};

export const assertQuotaAvailable = async (
  schoolId: string,
  usageType: QuotaUsageType,
  amount: number,
  delegate: PrismaDelegate = prisma,
) => {
  const snapshot = await getQuotaSnapshot(schoolId, delegate);
  if (!snapshot.subscription || !snapshot.plan) {
    throw new AppError(
      'SUBSCRIPTION_REQUIRED',
      'Paket langganan aktif wajib tersedia untuk memakai AI.',
      402,
    );
  }
  const quota = (snapshot.quotas as any)[usageType];
  if (!quota || quota.remaining < amount) {
    throw new AppError('AI_QUOTA_EXCEEDED', 'Kuota AI tenant aktif tidak mencukupi.', 429);
  }
  return { ...snapshot, quota };
};

export const consumeQuota = async (
  schoolId: string,
  usageType: QuotaUsageType,
  amount: number,
  sourceType: string,
  sourceId: string,
  actorId: string | null | undefined,
  metadata: Record<string, unknown>,
  delegate: PrismaDelegate = prisma,
) => {
  await (delegate as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quota:${schoolId}:${usageType}`}))`;
  const available = await assertQuotaAvailable(schoolId, usageType, amount, delegate);
  const ledger = await delegate.quotaLedger.create({
    data: {
      schoolId,
      subscriptionId: available.subscription?.id,
      usageType,
      amount,
      periodStart: available.subscription!.currentPeriodStart,
      periodEnd: available.subscription!.currentPeriodEnd,
      sourceType,
      sourceId,
      actorId: actorId ?? null,
      metadata: metadata as any,
    },
  });
  return { ledger, snapshot: await getQuotaSnapshot(schoolId, delegate) };
};
