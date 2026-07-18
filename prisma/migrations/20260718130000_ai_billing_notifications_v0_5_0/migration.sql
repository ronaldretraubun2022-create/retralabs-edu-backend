-- Backend Phase 5: AI jobs, subscription plans, payments, quota ledger, and internal notifications.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AiProvider') THEN
    CREATE TYPE "AiProvider" AS ENUM ('MOCK', 'OPENAI');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AiRequestType') THEN
    CREATE TYPE "AiRequestType" AS ENUM ('NEWS_GENERATION', 'AUDIO_TRANSCRIPTION', 'IMAGE_GENERATION');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AiRequestStatus') THEN
    CREATE TYPE "AiRequestStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SubscriptionPlanStatus') THEN
    CREATE TYPE "SubscriptionPlanStatus" AS ENUM ('ACTIVE', 'INACTIVE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BillingInterval') THEN
    CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'YEARLY');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SubscriptionStatus') THEN
    CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentProvider') THEN
    CREATE TYPE "PaymentProvider" AS ENUM ('MOCK');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PaymentStatus') THEN
    CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'QuotaUsageType') THEN
    CREATE TYPE "QuotaUsageType" AS ENUM ('AI_NEWS', 'AI_TRANSCRIPTION_MINUTE', 'AI_IMAGE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationType') THEN
    CREATE TYPE "NotificationType" AS ENUM ('AI_JOB_COMPLETED', 'AI_JOB_FAILED', 'PAYMENT_PENDING', 'PAYMENT_PAID', 'QUOTA_LOW', 'QUOTA_EXHAUSTED', 'SUBSCRIPTION_CHANGED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationStatus') THEN
    CREATE TYPE "NotificationStatus" AS ENUM ('UNREAD', 'READ', 'ARCHIVED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "subscription_plans" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "status" "SubscriptionPlanStatus" NOT NULL DEFAULT 'ACTIVE',
  "priceCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'IDR',
  "billingInterval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
  "aiNewsQuota" INTEGER NOT NULL,
  "aiTranscriptionMinutesQuota" INTEGER NOT NULL,
  "aiImageQuota" INTEGER NOT NULL,
  "maxUsers" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "school_subscriptions" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "planId" UUID NOT NULL,
  "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
  "currentPeriodStart" TIMESTAMP(3) NOT NULL,
  "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
  "trialEndsAt" TIMESTAMP(3),
  "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  "cancelledAt" TIMESTAMP(3),
  "provider" "PaymentProvider" NOT NULL DEFAULT 'MOCK',
  "providerCustomerRef" TEXT,
  "providerSubscriptionRef" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "school_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "payment_transactions" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "subscriptionId" UUID,
  "planId" UUID NOT NULL,
  "provider" "PaymentProvider" NOT NULL DEFAULT 'MOCK',
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amountCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'IDR',
  "invoiceNumber" TEXT NOT NULL,
  "externalReference" TEXT,
  "checkoutUrl" TEXT,
  "expiresAt" TIMESTAMP(3),
  "paidAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "quota_ledgers" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "subscriptionId" UUID,
  "usageType" "QuotaUsageType" NOT NULL,
  "amount" INTEGER NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" UUID,
  "actorId" UUID,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quota_ledgers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ai_generation_jobs" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "requestedById" UUID,
  "provider" "AiProvider" NOT NULL DEFAULT 'MOCK',
  "requestType" "AiRequestType" NOT NULL,
  "status" "AiRequestStatus" NOT NULL DEFAULT 'QUEUED',
  "prompt" TEXT NOT NULL,
  "input" JSONB NOT NULL DEFAULT '{}',
  "output" JSONB,
  "model" TEXT,
  "externalRequestId" TEXT,
  "quotaUsageType" "QuotaUsageType" NOT NULL,
  "quotaAmount" INTEGER NOT NULL,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ai_generation_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "internal_notifications" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "recipientUserId" UUID,
  "type" "NotificationType" NOT NULL,
  "status" "NotificationStatus" NOT NULL DEFAULT 'UNREAD',
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "actionUrl" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "readAt" TIMESTAMP(3),
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "internal_notifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "subscription_plans_code_key" ON "subscription_plans"("code");
CREATE INDEX IF NOT EXISTS "subscription_plans_status_deletedAt_idx" ON "subscription_plans"("status", "deletedAt");
CREATE INDEX IF NOT EXISTS "subscription_plans_priceCents_idx" ON "subscription_plans"("priceCents");

CREATE UNIQUE INDEX IF NOT EXISTS "school_subscriptions_schoolId_key" ON "school_subscriptions"("schoolId");
CREATE INDEX IF NOT EXISTS "school_subscriptions_schoolId_status_idx" ON "school_subscriptions"("schoolId", "status");
CREATE INDEX IF NOT EXISTS "school_subscriptions_planId_idx" ON "school_subscriptions"("planId");
CREATE INDEX IF NOT EXISTS "school_subscriptions_currentPeriodEnd_idx" ON "school_subscriptions"("currentPeriodEnd");

CREATE UNIQUE INDEX IF NOT EXISTS "payment_transactions_invoiceNumber_key" ON "payment_transactions"("invoiceNumber");
CREATE INDEX IF NOT EXISTS "payment_transactions_schoolId_status_createdAt_idx" ON "payment_transactions"("schoolId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "payment_transactions_subscriptionId_idx" ON "payment_transactions"("subscriptionId");
CREATE INDEX IF NOT EXISTS "payment_transactions_planId_idx" ON "payment_transactions"("planId");
CREATE INDEX IF NOT EXISTS "payment_transactions_externalReference_idx" ON "payment_transactions"("externalReference");

CREATE INDEX IF NOT EXISTS "quota_ledgers_schoolId_usageType_periodStart_periodEnd_idx" ON "quota_ledgers"("schoolId", "usageType", "periodStart", "periodEnd");
CREATE INDEX IF NOT EXISTS "quota_ledgers_subscriptionId_idx" ON "quota_ledgers"("subscriptionId");
CREATE INDEX IF NOT EXISTS "quota_ledgers_actorId_idx" ON "quota_ledgers"("actorId");
CREATE INDEX IF NOT EXISTS "quota_ledgers_sourceType_sourceId_idx" ON "quota_ledgers"("sourceType", "sourceId");

CREATE INDEX IF NOT EXISTS "ai_generation_jobs_schoolId_requestType_status_createdAt_idx" ON "ai_generation_jobs"("schoolId", "requestType", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "ai_generation_jobs_requestedById_idx" ON "ai_generation_jobs"("requestedById");
CREATE INDEX IF NOT EXISTS "ai_generation_jobs_externalRequestId_idx" ON "ai_generation_jobs"("externalRequestId");

CREATE INDEX IF NOT EXISTS "internal_notifications_schoolId_status_createdAt_idx" ON "internal_notifications"("schoolId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "internal_notifications_recipientUserId_status_createdAt_idx" ON "internal_notifications"("recipientUserId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "internal_notifications_type_createdAt_idx" ON "internal_notifications"("type", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'school_subscriptions_schoolId_fkey') THEN
    ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'school_subscriptions_planId_fkey') THEN
    ALTER TABLE "school_subscriptions" ADD CONSTRAINT "school_subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_transactions_schoolId_fkey') THEN
    ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_transactions_subscriptionId_fkey') THEN
    ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "school_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_transactions_planId_fkey') THEN
    ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quota_ledgers_schoolId_fkey') THEN
    ALTER TABLE "quota_ledgers" ADD CONSTRAINT "quota_ledgers_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quota_ledgers_subscriptionId_fkey') THEN
    ALTER TABLE "quota_ledgers" ADD CONSTRAINT "quota_ledgers_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "school_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quota_ledgers_actorId_fkey') THEN
    ALTER TABLE "quota_ledgers" ADD CONSTRAINT "quota_ledgers_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_generation_jobs_schoolId_fkey') THEN
    ALTER TABLE "ai_generation_jobs" ADD CONSTRAINT "ai_generation_jobs_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_generation_jobs_requestedById_fkey') THEN
    ALTER TABLE "ai_generation_jobs" ADD CONSTRAINT "ai_generation_jobs_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'internal_notifications_schoolId_fkey') THEN
    ALTER TABLE "internal_notifications" ADD CONSTRAINT "internal_notifications_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'internal_notifications_recipientUserId_fkey') THEN
    ALTER TABLE "internal_notifications" ADD CONSTRAINT "internal_notifications_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
