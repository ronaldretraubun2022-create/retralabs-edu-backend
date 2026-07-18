-- Licensing system v0.7.0 for RetraLabs Edu frontend v2.1.0.
-- Non-destructive migration: creates license tables, enums, indexes, and foreign keys.

CREATE TYPE "LicenseStatus" AS ENUM (
  'pending',
  'trial',
  'active',
  'expired',
  'suspended',
  'revoked',
  'invalid'
);

CREATE TYPE "LicenseActivationStatus" AS ENUM (
  'active',
  'deactivated',
  'blocked'
);

CREATE TYPE "LicenseAuditAction" AS ENUM (
  'LICENSE_CREATED',
  'LICENSE_ACTIVATED',
  'LICENSE_VALIDATED',
  'LICENSE_REFRESHED',
  'LICENSE_UPDATED',
  'LICENSE_DEACTIVATED',
  'LICENSE_EXPIRED',
  'LICENSE_SUSPENDED',
  'LICENSE_REVOKED',
  'ACTIVATION_REJECTED'
);

CREATE TABLE "licenses" (
  "id" UUID NOT NULL,
  "licenseKeyHash" TEXT NOT NULL,
  "licenseKeyPrefix" TEXT NOT NULL,
  "packageName" TEXT NOT NULL,
  "schoolId" UUID,
  "schoolName" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  "status" "LicenseStatus" NOT NULL DEFAULT 'pending',
  "activationLimit" INTEGER NOT NULL,
  "activeDeviceCount" INTEGER NOT NULL DEFAULT 0,
  "maximumUsers" INTEGER,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "activatedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "suspendedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "lastValidatedAt" TIMESTAMP(3),
  "offlineGraceDays" INTEGER NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "license_activations" (
  "id" UUID NOT NULL,
  "licenseId" UUID NOT NULL,
  "deviceIdHash" TEXT NOT NULL,
  "deviceName" TEXT,
  "appVersion" TEXT,
  "platform" TEXT,
  "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deactivatedAt" TIMESTAMP(3),
  "status" "LicenseActivationStatus" NOT NULL DEFAULT 'active',
  "ipAddressHash" TEXT,
  "userAgentSummary" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "license_activations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "license_audit_logs" (
  "id" UUID NOT NULL,
  "licenseId" UUID,
  "activationId" UUID,
  "action" "LicenseAuditAction" NOT NULL,
  "result" TEXT NOT NULL,
  "actorType" TEXT NOT NULL,
  "actorId" TEXT,
  "requestId" TEXT,
  "ipAddressHash" TEXT,
  "details" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "license_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "licenses_licenseKeyHash_key" ON "licenses"("licenseKeyHash");
CREATE INDEX "licenses_licenseKeyPrefix_idx" ON "licenses"("licenseKeyPrefix");
CREATE INDEX "licenses_status_idx" ON "licenses"("status");
CREATE INDEX "licenses_expiresAt_idx" ON "licenses"("expiresAt");
CREATE INDEX "licenses_schoolId_idx" ON "licenses"("schoolId");
CREATE INDEX "licenses_packageName_status_idx" ON "licenses"("packageName", "status");

CREATE UNIQUE INDEX "license_activations_licenseId_deviceIdHash_key"
  ON "license_activations"("licenseId", "deviceIdHash");
CREATE INDEX "license_activations_licenseId_status_idx"
  ON "license_activations"("licenseId", "status");
CREATE INDEX "license_activations_deviceIdHash_idx" ON "license_activations"("deviceIdHash");
CREATE INDEX "license_activations_lastSeenAt_idx" ON "license_activations"("lastSeenAt");

CREATE INDEX "license_audit_logs_licenseId_createdAt_idx"
  ON "license_audit_logs"("licenseId", "createdAt");
CREATE INDEX "license_audit_logs_activationId_createdAt_idx"
  ON "license_audit_logs"("activationId", "createdAt");
CREATE INDEX "license_audit_logs_action_createdAt_idx"
  ON "license_audit_logs"("action", "createdAt");
CREATE INDEX "license_audit_logs_requestId_idx" ON "license_audit_logs"("requestId");

ALTER TABLE "licenses"
  ADD CONSTRAINT "licenses_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "schools"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "license_activations"
  ADD CONSTRAINT "license_activations_licenseId_fkey"
  FOREIGN KEY ("licenseId") REFERENCES "licenses"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "license_audit_logs"
  ADD CONSTRAINT "license_audit_logs_licenseId_fkey"
  FOREIGN KEY ("licenseId") REFERENCES "licenses"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "license_audit_logs"
  ADD CONSTRAINT "license_audit_logs_activationId_fkey"
  FOREIGN KEY ("activationId") REFERENCES "license_activations"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
