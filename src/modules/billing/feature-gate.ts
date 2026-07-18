import type { PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../database/prisma.js';

type Delegate = PrismaClient | typeof prisma;

export type FeatureCode =
  | 'AI_GENERATION'
  | 'EXPORT_PDF'
  | 'EXPORT_DOCX'
  | 'APPROVAL'
  | 'AUDIT_LOG'
  | 'MULTI_SCHOOL'
  | 'ADVANCED_REPORTS'
  | 'FILE_UPLOAD'
  | 'PRIORITY_SUPPORT';

export const allFeatureCodes: FeatureCode[] = [
  'AI_GENERATION',
  'EXPORT_PDF',
  'EXPORT_DOCX',
  'APPROVAL',
  'AUDIT_LOG',
  'MULTI_SCHOOL',
  'ADVANCED_REPORTS',
  'FILE_UPLOAD',
  'PRIORITY_SUPPORT',
];

const activeStatuses = ['TRIAL', 'TRIALING', 'ACTIVE', 'PAST_DUE'] as const;

const fallbackFreePlan = {
  id: null,
  code: 'FREE',
  name: 'Free',
  price: 0,
  priceCents: 0,
  currency: 'IDR',
  billingInterval: 'MONTHLY',
  maxUsers: 5,
  maxSchools: 1,
  aiUnits: 10,
  storageBytes: 50 * 1024 * 1024,
  features: {
    AI_GENERATION: true,
    EXPORT_PDF: true,
    EXPORT_DOCX: true,
    APPROVAL: false,
    AUDIT_LOG: false,
    MULTI_SCHOOL: false,
    ADVANCED_REPORTS: false,
    FILE_UPLOAD: true,
    PRIORITY_SUPPORT: false,
  },
};

const decimalNumber = (value: unknown) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (value && typeof (value as any).toNumber === 'function') return (value as any).toNumber();
  return Number(value ?? 0);
};

export const normalizePlan = (plan: any) => ({
  ...plan,
  price: decimalNumber(plan.price),
  storageBytes: decimalNumber(plan.storageBytes),
  features: plan.features && typeof plan.features === 'object' ? plan.features : {},
});

export const getEffectiveSubscription = async (schoolId: string, delegate: Delegate = prisma) => {
  const now = new Date();
  const subscription = await delegate.schoolSubscription.findFirst({
    where: {
      schoolId,
      status: { in: activeStatuses as any },
      currentPeriodStart: { lte: now },
      currentPeriodEnd: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  });
  if (subscription) {
    const plan = await delegate.subscriptionPlan.findFirst({
      where: { id: subscription.planId, isActive: true, deletedAt: null },
    });
    if (plan && !['EXPIRED', 'SUSPENDED', 'CANCELLED'].includes(subscription.status)) {
      return { subscription, plan: normalizePlan(plan), source: 'SUBSCRIPTION' as const };
    }
  }

  const freePlan = await delegate.subscriptionPlan.findFirst({
    where: { code: 'FREE', isActive: true, deletedAt: null },
  });
  return {
    subscription: null,
    plan: freePlan ? normalizePlan(freePlan) : fallbackFreePlan,
    source: 'FREE' as const,
  };
};

export const hasFeature = async (
  schoolId: string,
  feature: FeatureCode,
  delegate: Delegate = prisma,
) => {
  const effective = await getEffectiveSubscription(schoolId, delegate);
  return Boolean((effective.plan.features as Record<string, unknown>)[feature]);
};

export const assertFeatureEnabled = async (
  schoolId: string,
  feature: FeatureCode,
  delegate: Delegate = prisma,
) => {
  if (!(await hasFeature(schoolId, feature, delegate))) {
    throw new AppError('FEATURE_NOT_AVAILABLE', `Fitur ${feature} tidak tersedia pada paket aktif.`, 403);
  }
};

export const assertMaxUsers = async (schoolId: string, delegate: Delegate = prisma) => {
  const effective = await getEffectiveSubscription(schoolId, delegate);
  const maxUsers = Number(effective.plan.maxUsers ?? 0);
  if (!maxUsers) return;
  const activeUsers = await delegate.schoolMembership.count({
    where: { schoolId, status: 'ACTIVE', deletedAt: null },
  });
  if (activeUsers >= maxUsers) {
    throw new AppError('PLAN_LIMIT_EXCEEDED', 'Batas user aktif paket sudah tercapai.', 409);
  }
};

export const assertMaxSchools = async (
  ownerUserId: string,
  activeSchoolId: string,
  delegate: Delegate = prisma,
) => {
  const effective = await getEffectiveSubscription(activeSchoolId, delegate);
  const maxSchools = Number(effective.plan.maxSchools ?? 0);
  if (!maxSchools) return;
  const activeSchools = await delegate.schoolMembership.count({
    where: { userId: ownerUserId, status: 'ACTIVE', deletedAt: null },
  });
  if (activeSchools >= maxSchools) {
    throw new AppError('PLAN_LIMIT_EXCEEDED', 'Batas multi-school paket sudah tercapai.', 409);
  }
};

export const getPlanStorageBytes = async (schoolId: string, delegate: Delegate = prisma) => {
  const effective = await getEffectiveSubscription(schoolId, delegate);
  return Number(effective.plan.storageBytes ?? 0);
};
