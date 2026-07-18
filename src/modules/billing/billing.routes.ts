import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { AppError, conflict, notFound } from '../../common/errors/app-error.js';
import { uuidParamSchema } from '../../common/schemas/common.schemas.js';
import {
  billingListQuerySchema,
  cancellationSchema,
  changePlanSchema,
  checkoutSubscriptionSchema,
  createSubscriptionPlanSchema,
  paymentWebhookSchema,
  subscriptionPlanQuerySchema,
  updateSubscriptionPlanSchema,
  usageAdjustmentSchema,
  usageLedgerQuerySchema,
} from '../../common/schemas/phase5.schemas.js';
import { ensureSchool } from '../../common/utils/crud.js';
import { paginated, success } from '../../common/utils/response.js';
import { prisma } from '../../database/prisma.js';
import {
  getActiveSchoolId,
  requireAuth,
  requireSystemRole,
  requireTenantRole,
} from '../auth/auth.guard.js';
import { tenantReadRoles } from '../auth/roles.js';
import { createInternalNotification } from '../notifications/service.js';
import { getEffectiveSubscription } from './feature-gate.js';
import { getPaymentProvider } from './payment-provider.js';
import { getUsageSummary, getUsageUsed, recordUsage } from './usage.js';

const billingAdminRoles = ['OWNER', 'SCHOOL_ADMIN'] as any[];
const usageAdjustRoles = ['OWNER', 'SCHOOL_ADMIN'] as any[];
const billingReadGuard = requireTenantRole(tenantReadRoles);
const billingWriteGuard = requireTenantRole(billingAdminRoles);
const usageAdjustGuard = requireTenantRole(usageAdjustRoles);
const planAdminGuard = requireSystemRole(['SUPER_ADMIN']);

const sensitiveKeyPattern =
  /password|token|secret|authorization|cookie|credential|checkoutUrl|raw/i;

const safeAuditMetadata = (metadata: Record<string, unknown>) =>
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
      metadata: safeAuditMetadata(metadata) as any,
      ipAddress: request.ip?.slice(0, 64),
      userAgent: request.headers['user-agent']?.slice(0, 255),
      requestId: request.id,
    },
  });

const invoiceNumber = () =>
  `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`;

const amountToCents = (amount: number) => Math.round(amount * 100);

const decimalNumber = (value: unknown) => {
  if (typeof value === 'number') return value;
  if (value && typeof (value as any).toNumber === 'function') return (value as any).toNumber();
  return Number(value ?? 0);
};

const addBillingPeriod = (from: Date, interval: 'MONTHLY' | 'YEARLY') => {
  const until = new Date(from);
  if (interval === 'YEARLY') until.setFullYear(until.getFullYear() + 1);
  else until.setMonth(until.getMonth() + 1);
  return until;
};

const planPayload = (body: any) => {
  const price = Number(body.price ?? 0);
  return {
    ...body,
    status: body.isActive === false ? 'INACTIVE' : 'ACTIVE',
    price,
    priceCents: body.priceCents ?? amountToCents(price),
    aiNewsQuota: body.aiNewsQuota ?? body.aiUnits,
    aiTranscriptionMinutesQuota: body.aiTranscriptionMinutesQuota ?? body.aiUnits,
    aiImageQuota: body.aiImageQuota ?? body.aiUnits,
  };
};

const planWhere = (query: any) => ({
  ...(query.includeDeleted ? {} : { deletedAt: null }),
  ...(query.status ? { status: query.status } : {}),
  ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
  ...(query.search
    ? {
        OR: [
          { code: { contains: query.search, mode: 'insensitive' as const } },
          { name: { contains: query.search, mode: 'insensitive' as const } },
        ],
      }
    : {}),
});

const activeSubscriptionStatuses = ['TRIAL', 'TRIALING', 'ACTIVE', 'PAST_DUE'] as const;

const activateSubscription = async (
  schoolId: string,
  plan: any,
  paymentId: string | null,
  request: FastifyRequest | null,
  delegate: typeof prisma = prisma,
) => {
  const now = new Date();
  const currentPeriodEnd = addBillingPeriod(now, plan.billingInterval);
  await delegate.schoolSubscription.updateMany({
    where: { schoolId, status: { in: activeSubscriptionStatuses as any } },
    data: { status: 'EXPIRED', cancelledAt: now },
  });
  const subscription = await delegate.schoolSubscription.create({
    data: {
      schoolId,
      planId: plan.id,
      status: 'ACTIVE',
      currentPeriodStart: now,
      currentPeriodEnd,
      provider: 'MOCK',
      providerCustomerRef: `school_${schoolId}`,
      providerSubscriptionRef: paymentId ? `payment_${paymentId}` : `manual_${schoolId}`,
      metadata: { paymentId },
    },
  });
  if (paymentId) {
    await delegate.paymentTransaction.update({
      where: { id: paymentId },
      data: { status: 'PAID', paidAt: now, subscriptionId: subscription.id },
    });
  }
  await createInternalNotification(
    {
      schoolId,
      recipientUserId: request?.auth?.userId ?? null,
      type: 'SUBSCRIPTION_ACTIVATED',
      title: 'Subscription sekolah aktif',
      body: `Paket ${plan.name} aktif sampai ${currentPeriodEnd.toISOString().slice(0, 10)}.`,
      actionUrl: '/subscription',
      metadata: { subscriptionId: subscription.id, planId: plan.id, paymentId },
    },
    delegate,
  );
  if (request) {
    await auditLog(
      request,
      'SUBSCRIPTION_ACTIVATED',
      'SchoolSubscription',
      subscription.id,
      { planId: plan.id, paymentId },
      delegate,
    );
  }
  return subscription;
};

export const billingRoutes = async (app: FastifyInstance) => {
  app.get('/subscription-plans', requireAuth, async (request) => {
    const query = subscriptionPlanQuerySchema.parse(request.query);
    const where = planWhere(query);
    const [data, total] = await Promise.all([
      prisma.subscriptionPlan.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { price: 'asc' },
      }),
      prisma.subscriptionPlan.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.post('/subscription-plans', planAdminGuard, async (request, reply) => {
    const body = createSubscriptionPlanSchema.parse(request.body);
    const created = await prisma.subscriptionPlan.create({ data: planPayload(body) as any });
    await auditLog(request, 'SUBSCRIPTION_PLAN_CREATE', 'SubscriptionPlan', created.id, {
      code: created.code,
    });
    return reply.status(201).send(success(created));
  });

  app.patch('/subscription-plans/:id', planAdminGuard, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await prisma.subscriptionPlan.findFirst({ where: { id } });
    if (!existing) throw notFound('Paket langganan tidak ditemukan.');
    const body = updateSubscriptionPlanSchema.parse(request.body);
    const updated = await prisma.subscriptionPlan.update({
      where: { id },
      data: planPayload({ ...existing, ...body }) as any,
    });
    await auditLog(request, 'SUBSCRIPTION_PLAN_UPDATE', 'SubscriptionPlan', id, {
      code: updated.code,
    });
    return success(updated);
  });

  app.delete('/subscription-plans/:id', planAdminGuard, async (request) => {
    const { id } = uuidParamSchema.parse(request.params);
    const existing = await prisma.subscriptionPlan.findFirst({ where: { id } });
    if (!existing) throw notFound('Paket langganan tidak ditemukan.');
    const updated = await prisma.subscriptionPlan.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'INACTIVE', isActive: false },
    });
    await auditLog(request, 'SUBSCRIPTION_PLAN_DELETE', 'SubscriptionPlan', id);
    return success(updated);
  });

  const getSubscription = async (request: FastifyRequest) => {
    const schoolId = getActiveSchoolId(request);
    return success(await getEffectiveSubscription(schoolId));
  };
  app.get('/subscription', billingReadGuard, getSubscription);
  app.get('/billing/subscription', billingReadGuard, getSubscription);

  const getQuota = async (request: FastifyRequest) => {
    const schoolId = getActiveSchoolId(request);
    const effective = await getEffectiveSubscription(schoolId);
    const aiUsed = await getUsageUsed(schoolId, 'AI', undefined);
    const storageUsed = await getUsageUsed(schoolId, 'STORAGE', undefined);
    return success({
      subscription: effective.subscription,
      plan: effective.plan,
      usage: {
        AI: {
          limit: effective.plan.aiUnits,
          used: aiUsed,
          remaining: Math.max(effective.plan.aiUnits - aiUsed, 0),
        },
        STORAGE: {
          limit: effective.plan.storageBytes,
          used: storageUsed,
          remaining: Math.max(Number(effective.plan.storageBytes ?? 0) - storageUsed, 0),
        },
      },
      quotas: {
        AI_UNIT: {
          limit: effective.plan.aiUnits,
          used: aiUsed,
          remaining: Math.max(effective.plan.aiUnits - aiUsed, 0),
        },
      },
    });
  };
  app.get('/billing/quota', billingReadGuard, getQuota);

  const listPayments = async (request: FastifyRequest) => {
    const schoolId = getActiveSchoolId(request);
    const query = billingListQuerySchema.parse(request.query);
    const where = { schoolId, ...(query.status ? { status: query.status } : {}) };
    const [data, total] = await Promise.all([
      prisma.paymentTransaction.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.paymentTransaction.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  };
  app.get('/payments', billingReadGuard, listPayments);
  app.get('/billing/payments', billingReadGuard, listPayments);

  app.get('/payments/:id', billingReadGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const payment = await prisma.paymentTransaction.findFirst({ where: { id, schoolId } });
    if (!payment) throw notFound('Pembayaran tidak ditemukan.');
    return success(payment);
  });

  const checkoutHandler = async (request: FastifyRequest, reply: any) => {
    const schoolId = getActiveSchoolId(request);
    await ensureSchool(schoolId);
    const body = checkoutSubscriptionSchema.parse(request.body);
    const idempotencyKey = request.headers['idempotency-key']?.toString();
    if (idempotencyKey) {
      const existing = await prisma.paymentTransaction.findFirst({
        where: { schoolId, idempotencyKey },
      });
      if (existing) {
        if (existing.planId !== body.planId) {
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'Idempotency-Key sudah dipakai untuk request berbeda.',
            409,
          );
        }
        return reply.status(200).send(success(existing));
      }
    }
    const plan = await prisma.subscriptionPlan.findFirst({
      where: { id: body.planId, isActive: true, deletedAt: null },
    });
    if (!plan) throw notFound('Paket langganan aktif tidak ditemukan.');
    const provider = getPaymentProvider(body.provider);
    const amount = decimalNumber((plan as any).price);
    const invoice = invoiceNumber();
    const checkout = await provider.createCheckout({
      invoiceNumber: invoice,
      amount,
      currency: plan.currency,
      schoolId,
      planCode: plan.code,
      provider: body.provider,
    });
    const payment = await prisma.$transaction(async (tx) => {
      const created = await tx.paymentTransaction.create({
        data: {
          schoolId,
          planId: plan.id,
          provider: checkout.provider,
          status: amount === 0 ? 'PAID' : 'PENDING',
          amount,
          amountCents: amountToCents(amount),
          currency: plan.currency,
          invoiceNumber: invoice,
          externalReference: checkout.externalReference,
          checkoutUrl: checkout.checkoutUrl,
          idempotencyKey: idempotencyKey ?? null,
          expiresAt: checkout.expiresAt,
          paidAt: amount === 0 ? new Date() : null,
          metadata: { planCode: plan.code },
        },
      });
      if (amount === 0) {
        await activateSubscription(schoolId, plan, created.id, request, tx as any);
      } else {
        await createInternalNotification(
          {
            schoolId,
            recipientUserId: request.auth?.userId ?? null,
            type: 'PAYMENT_PENDING',
            title: 'Pembayaran paket menunggu konfirmasi',
            body: `Invoice ${invoice} untuk paket ${plan.name} sudah dibuat.`,
            actionUrl: `/payments/${created.id}`,
            metadata: { paymentId: created.id, planId: plan.id },
          },
          tx as any,
        );
      }
      await auditLog(
        request,
        'PAYMENT_CHECKOUT_CREATE',
        'PaymentTransaction',
        created.id,
        { planId: plan.id, amount, provider: checkout.provider },
        tx as any,
      );
      return created;
    });
    return reply.status(201).send(success(payment));
  };
  app.post('/subscription/checkout', billingWriteGuard, checkoutHandler);
  app.post('/billing/subscription/checkout', billingWriteGuard, checkoutHandler);

  const mockConfirm = async (request: FastifyRequest) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const payment = await prisma.paymentTransaction.findFirst({ where: { id, schoolId } });
    if (!payment) throw notFound('Pembayaran tidak ditemukan.');
    if (payment.status === 'PAID') return success(payment);
    if (payment.status !== 'PENDING')
      throw conflict('Pembayaran tidak berada pada status PENDING.');
    const plan = await prisma.subscriptionPlan.findFirst({ where: { id: payment.planId } });
    if (!plan) throw notFound('Paket langganan tidak ditemukan.');
    const result = await prisma.$transaction(async (tx) => {
      const subscription = await activateSubscription(
        schoolId,
        plan,
        payment.id,
        request,
        tx as any,
      );
      await createInternalNotification(
        {
          schoolId,
          recipientUserId: request.auth?.userId ?? null,
          type: 'PAYMENT_PAID',
          title: 'Pembayaran paket berhasil',
          body: `Invoice ${payment.invoiceNumber} berhasil dibayar.`,
          actionUrl: '/subscription',
          metadata: { paymentId: payment.id, subscriptionId: subscription.id },
        },
        tx as any,
      );
      return {
        payment: await tx.paymentTransaction.findFirst({ where: { id: payment.id } }),
        subscription,
      };
    });
    return success(result);
  };
  app.post('/payments/:id/mock-confirm', billingWriteGuard, mockConfirm);
  app.post('/billing/payments/:id/mock-confirm', billingWriteGuard, mockConfirm);

  app.post('/payments/:id/cancel', billingWriteGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const { id } = uuidParamSchema.parse(request.params);
    const payment = await prisma.paymentTransaction.findFirst({ where: { id, schoolId } });
    if (!payment) throw notFound('Pembayaran tidak ditemukan.');
    if (payment.status !== 'PENDING')
      throw conflict('Hanya pembayaran PENDING yang dapat dibatalkan.');
    await getPaymentProvider(payment.provider as any).cancelPayment(
      payment.externalReference ?? payment.invoiceNumber,
    );
    const updated = await prisma.paymentTransaction.update({
      where: { id },
      data: { status: 'CANCELLED', failedAt: new Date() },
    });
    await auditLog(request, 'PAYMENT_CANCEL', 'PaymentTransaction', id);
    return success(updated);
  });

  app.post('/subscription/change-plan', billingWriteGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const body = changePlanSchema.parse(request.body);
    const plan = await prisma.subscriptionPlan.findFirst({
      where: { id: body.planId, isActive: true, deletedAt: null },
    });
    if (!plan) throw notFound('Paket langganan aktif tidak ditemukan.');
    const subscription = await prisma.$transaction((tx) =>
      activateSubscription(schoolId, plan, null, request, tx as any),
    );
    await auditLog(request, 'SUBSCRIPTION_PLAN_CHANGED', 'SchoolSubscription', subscription.id, {
      planId: plan.id,
    });
    return success(subscription);
  });

  app.post('/subscription/cancel', billingWriteGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const body = cancellationSchema.parse(request.body ?? {});
    const subscription = await prisma.schoolSubscription.findFirst({
      where: { schoolId, status: { in: activeSubscriptionStatuses as any } },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw notFound('Subscription aktif tidak ditemukan.');
    const updated = await prisma.schoolSubscription.update({
      where: { id: subscription.id },
      data: {
        status: 'CANCELLED',
        cancelAtPeriodEnd: false,
        cancelledAt: new Date(),
        metadata: { ...(subscription.metadata as any), cancellationReason: body.reason },
      },
    });
    await auditLog(request, 'SUBSCRIPTION_CANCELLED', 'SchoolSubscription', updated.id, {
      reason: body.reason,
    });
    return success(updated);
  });

  app.post('/subscription/reactivate', billingWriteGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const subscription = await prisma.schoolSubscription.findFirst({
      where: { schoolId, status: 'CANCELLED' },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw notFound('Subscription cancelled tidak ditemukan.');
    const updated = await prisma.schoolSubscription.update({
      where: { id: subscription.id },
      data: { status: 'ACTIVE', cancelledAt: null, cancelAtPeriodEnd: false },
    });
    await auditLog(request, 'SUBSCRIPTION_REACTIVATED', 'SchoolSubscription', updated.id);
    return success(updated);
  });

  app.get('/subscription/history', billingReadGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    return success(
      await prisma.schoolSubscription.findMany({
        where: { schoolId },
        orderBy: { createdAt: 'desc' },
      }),
    );
  });

  app.get('/usage', billingReadGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    const query = usageLedgerQuerySchema.parse(request.query);
    const where = {
      schoolId,
      ...(query.category ? { category: query.category } : {}),
      ...(query.feature ? { feature: query.feature } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.usageLedger.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.usageLedger.count({ where }),
    ]);
    return paginated(data, query.page, query.limit, total);
  });

  app.get('/usage/summary', billingReadGuard, async (request) => {
    const schoolId = getActiveSchoolId(request);
    return success(await getUsageSummary(schoolId));
  });

  app.post('/usage/adjustments', usageAdjustGuard, async (request, reply) => {
    const schoolId = getActiveSchoolId(request);
    const body = usageAdjustmentSchema.parse(request.body);
    const effective = await getEffectiveSubscription(schoolId);
    const ledger = await recordUsage({
      schoolId,
      userId: request.auth?.userId ?? null,
      subscriptionId: effective.subscription?.id ?? null,
      category: body.category,
      feature: body.feature,
      units: body.units,
      direction: body.direction,
      referenceType: 'ManualUsageAdjustment',
      idempotencyKey: body.idempotencyKey,
      metadata: body.metadata,
    });
    return reply.status(201).send(success(ledger));
  });

  app.post('/webhooks/payments/:provider', async (request) => {
    const providerParam = (request.params as { provider: string }).provider.toUpperCase();
    if (!['MOCK', 'MANUAL'].includes(providerParam)) {
      throw new AppError(
        'PAYMENT_PROVIDER_UNSUPPORTED',
        'Provider pembayaran tidak didukung.',
        400,
      );
    }
    const body = paymentWebhookSchema.parse(request.body);
    const rawPayload = JSON.stringify(request.body ?? {});
    const webhook = await getPaymentProvider(providerParam as any).handleWebhook({
      provider: providerParam as any,
      signature: request.headers['x-payment-signature']?.toString(),
      rawPayload,
      payload: body,
    });
    const duplicate = await prisma.paymentWebhookEvent.findFirst({
      where: { provider: providerParam as any, eventId: webhook.eventId },
    });
    if (duplicate) return success({ duplicate: true, event: duplicate });
    const payment = await prisma.paymentTransaction.findFirst({
      where: { invoiceNumber: webhook.invoiceNumber, provider: providerParam as any },
    });
    if (!payment) throw notFound('Pembayaran webhook tidak ditemukan.');
    const plan = await prisma.subscriptionPlan.findFirst({ where: { id: payment.planId } });
    if (!plan) throw notFound('Paket langganan tidak ditemukan.');
    const result = await prisma.$transaction(async (tx) => {
      const event = await tx.paymentWebhookEvent.create({
        data: {
          provider: providerParam as any,
          eventId: webhook.eventId,
          paymentTransactionId: payment.id,
          status: 'PROCESSING',
          eventType: body.type,
          metadata: { invoiceNumber: webhook.invoiceNumber },
        },
      });
      let updatedPayment = payment;
      let subscription = null;
      if (webhook.status === 'PAID' && payment.status !== 'PAID') {
        subscription = await activateSubscription(
          payment.schoolId,
          plan,
          payment.id,
          null,
          tx as any,
        );
        updatedPayment = (await tx.paymentTransaction.findFirst({
          where: { id: payment.id },
        })) as any;
        await createInternalNotification(
          {
            schoolId: payment.schoolId,
            type: 'PAYMENT_PAID',
            title: 'Pembayaran berhasil',
            body: `Invoice ${payment.invoiceNumber} berhasil diverifikasi.`,
            actionUrl: '/subscription',
            metadata: { paymentId: payment.id },
          },
          tx as any,
        );
      } else if (webhook.status !== 'PAID' && payment.status === 'PENDING') {
        updatedPayment = await tx.paymentTransaction.update({
          where: { id: payment.id },
          data: { status: webhook.status as any, failedAt: new Date() },
        });
        await createInternalNotification(
          {
            schoolId: payment.schoolId,
            type: 'PAYMENT_FAILED',
            title: 'Pembayaran gagal',
            body: `Invoice ${payment.invoiceNumber} berstatus ${webhook.status}.`,
            actionUrl: `/payments/${payment.id}`,
            metadata: { paymentId: payment.id },
          },
          tx as any,
        );
      }
      const processed = await tx.paymentWebhookEvent.update({
        where: { id: event.id },
        data: { status: 'PROCESSED', processedAt: new Date() },
      });
      return { event: processed, payment: updatedPayment, subscription };
    });
    return success(result);
  });
};
