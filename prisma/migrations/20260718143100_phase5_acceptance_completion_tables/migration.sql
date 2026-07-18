-- Backend Phase 5 acceptance completion tables and backfill.
-- Runs after enum values are committed by the previous migration.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UsageCategory') THEN
    CREATE TYPE "UsageCategory" AS ENUM ('AI', 'STORAGE', 'EXPORT', 'USERS', 'DOCUMENTS');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'UsageDirection') THEN
    CREATE TYPE "UsageDirection" AS ENUM ('DEBIT', 'CREDIT', 'ADJUSTMENT');
  END IF;
END $$;

ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "price" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "maxSchools" INTEGER;
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "aiUnits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "storageBytes" DECIMAL(20,0) NOT NULL DEFAULT 0;
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "features" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "subscription_plans" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;

UPDATE "subscription_plans"
SET
  "price" = CASE WHEN "price" = 0 THEN ("priceCents"::DECIMAL / 100) ELSE "price" END,
  "aiUnits" = CASE
    WHEN "aiUnits" = 0 THEN COALESCE("aiNewsQuota", 0) + COALESCE("aiTranscriptionMinutesQuota", 0) + COALESCE("aiImageQuota", 0)
    ELSE "aiUnits"
  END,
  "features" = CASE
    WHEN "features" = '{}'::jsonb THEN jsonb_build_object(
      'AI_GENERATION', true,
      'EXPORT_PDF', true,
      'EXPORT_DOCX', true,
      'APPROVAL', true,
      'AUDIT_LOG', true,
      'FILE_UPLOAD', true
    )
    ELSE "features"
  END,
  "isActive" = ("status" = 'ACTIVE' AND "deletedAt" IS NULL);

CREATE INDEX IF NOT EXISTS "subscription_plans_isActive_deletedAt_idx" ON "subscription_plans"("isActive", "deletedAt");

ALTER TABLE "school_subscriptions" ALTER COLUMN "status" SET DEFAULT 'TRIAL';
DROP INDEX IF EXISTS "school_subscriptions_schoolId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "school_subscriptions_one_active_per_school_idx"
  ON "school_subscriptions"("schoolId")
  WHERE "status" IN ('TRIAL', 'TRIALING', 'ACTIVE', 'PAST_DUE');

ALTER TABLE "payment_transactions" ADD COLUMN IF NOT EXISTS "amount" DECIMAL(14,2) NOT NULL DEFAULT 0;
UPDATE "payment_transactions"
SET "amount" = CASE WHEN "amount" = 0 THEN ("amountCents"::DECIMAL / 100) ELSE "amount" END;

ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "documentId" UUID;
ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "promptTemplateId" UUID;
ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "usageUnits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "appliedAt" TIMESTAMP(3);
ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "appliedById" UUID;
ALTER TABLE "ai_generation_jobs" ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3);

ALTER TABLE "internal_notifications" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "ai_prompt_templates" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "feature" "AiRequestType" NOT NULL,
  "version" INTEGER NOT NULL,
  "systemPrompt" TEXT NOT NULL,
  "userPromptTemplate" TEXT NOT NULL,
  "outputSchema" JSONB NOT NULL DEFAULT '{}',
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "ai_prompt_templates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "usage_ledgers" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "userId" UUID,
  "subscriptionId" UUID,
  "category" "UsageCategory" NOT NULL,
  "feature" TEXT NOT NULL,
  "units" INTEGER NOT NULL,
  "direction" "UsageDirection" NOT NULL,
  "referenceType" TEXT NOT NULL,
  "referenceId" UUID,
  "idempotencyKey" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "usage_ledgers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "payment_webhook_events" (
  "id" UUID NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "eventId" TEXT NOT NULL,
  "paymentTransactionId" UUID,
  "status" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "metadata" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ai_prompt_templates_code_version_key" ON "ai_prompt_templates"("code", "version");
CREATE INDEX IF NOT EXISTS "ai_prompt_templates_code_feature_isActive_idx" ON "ai_prompt_templates"("code", "feature", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "ai_prompt_templates_one_active_code_feature_idx"
  ON "ai_prompt_templates"("code", "feature")
  WHERE "isActive" = true AND "deletedAt" IS NULL;

CREATE INDEX IF NOT EXISTS "ai_generation_jobs_documentId_idx" ON "ai_generation_jobs"("documentId");
CREATE INDEX IF NOT EXISTS "ai_generation_jobs_promptTemplateId_idx" ON "ai_generation_jobs"("promptTemplateId");
CREATE UNIQUE INDEX IF NOT EXISTS "ai_generation_jobs_schoolId_idempotencyKey_key"
  ON "ai_generation_jobs"("schoolId", "idempotencyKey")
  WHERE "idempotencyKey" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "usage_ledgers_schoolId_idempotencyKey_key" ON "usage_ledgers"("schoolId", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "usage_ledgers_schoolId_category_feature_createdAt_idx" ON "usage_ledgers"("schoolId", "category", "feature", "createdAt");
CREATE INDEX IF NOT EXISTS "usage_ledgers_subscriptionId_idx" ON "usage_ledgers"("subscriptionId");
CREATE INDEX IF NOT EXISTS "usage_ledgers_userId_idx" ON "usage_ledgers"("userId");
CREATE INDEX IF NOT EXISTS "usage_ledgers_referenceType_referenceId_idx" ON "usage_ledgers"("referenceType", "referenceId");

CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhook_events_provider_eventId_key" ON "payment_webhook_events"("provider", "eventId");
CREATE INDEX IF NOT EXISTS "payment_webhook_events_paymentTransactionId_idx" ON "payment_webhook_events"("paymentTransactionId");
CREATE INDEX IF NOT EXISTS "payment_webhook_events_provider_receivedAt_idx" ON "payment_webhook_events"("provider", "receivedAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_generation_jobs_documentId_fkey') THEN
    ALTER TABLE "ai_generation_jobs" ADD CONSTRAINT "ai_generation_jobs_documentId_fkey"
      FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_generation_jobs_promptTemplateId_fkey') THEN
    ALTER TABLE "ai_generation_jobs" ADD CONSTRAINT "ai_generation_jobs_promptTemplateId_fkey"
      FOREIGN KEY ("promptTemplateId") REFERENCES "ai_prompt_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_generation_jobs_appliedById_fkey') THEN
    ALTER TABLE "ai_generation_jobs" ADD CONSTRAINT "ai_generation_jobs_appliedById_fkey"
      FOREIGN KEY ("appliedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usage_ledgers_schoolId_fkey') THEN
    ALTER TABLE "usage_ledgers" ADD CONSTRAINT "usage_ledgers_schoolId_fkey"
      FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usage_ledgers_userId_fkey') THEN
    ALTER TABLE "usage_ledgers" ADD CONSTRAINT "usage_ledgers_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'usage_ledgers_subscriptionId_fkey') THEN
    ALTER TABLE "usage_ledgers" ADD CONSTRAINT "usage_ledgers_subscriptionId_fkey"
      FOREIGN KEY ("subscriptionId") REFERENCES "school_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_webhook_events_paymentTransactionId_fkey') THEN
    ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_paymentTransactionId_fkey"
      FOREIGN KEY ("paymentTransactionId") REFERENCES "payment_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
