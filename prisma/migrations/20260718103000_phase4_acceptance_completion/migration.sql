-- Phase 4 acceptance completion: forward-compatible changes after v0.4.0 draft migration.

-- Approval status finalization. Map the retired REJECTED value to REVISION_REQUESTED before replacing the enum.
ALTER TABLE "document_approval_requests" ALTER COLUMN "status" DROP DEFAULT;
CREATE TYPE "DocumentApprovalStatus_new" AS ENUM ('PENDING', 'APPROVED', 'REVISION_REQUESTED', 'CANCELLED');
ALTER TABLE "document_approval_requests"
  ALTER COLUMN "status" TYPE "DocumentApprovalStatus_new"
  USING (
    CASE
      WHEN "status"::text = 'REJECTED' THEN 'REVISION_REQUESTED'
      ELSE "status"::text
    END
  )::"DocumentApprovalStatus_new";
DROP TYPE "DocumentApprovalStatus";
ALTER TYPE "DocumentApprovalStatus_new" RENAME TO "DocumentApprovalStatus";
ALTER TABLE "document_approval_requests" ALTER COLUMN "status" SET DEFAULT 'PENDING';

-- Export format/status finalization. Retired MARKDOWN exports are kept as JSON metadata exports.
ALTER TABLE "document_exports" ALTER COLUMN "format" DROP DEFAULT;
CREATE TYPE "DocumentExportFormat_new" AS ENUM ('DOCX', 'PDF', 'JSON');
ALTER TABLE "document_exports"
  ALTER COLUMN "format" TYPE "DocumentExportFormat_new"
  USING (
    CASE
      WHEN "format"::text = 'MARKDOWN' THEN 'JSON'
      ELSE "format"::text
    END
  )::"DocumentExportFormat_new";
DROP TYPE "DocumentExportFormat";
ALTER TYPE "DocumentExportFormat_new" RENAME TO "DocumentExportFormat";

ALTER TABLE "document_exports" ALTER COLUMN "status" DROP DEFAULT;
CREATE TYPE "DocumentExportStatus_new" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED');
ALTER TABLE "document_exports"
  ALTER COLUMN "status" TYPE "DocumentExportStatus_new"
  USING (
    CASE
      WHEN "status"::text = 'READY' THEN 'COMPLETED'
      ELSE "status"::text
    END
  )::"DocumentExportStatus_new";
DROP TYPE "DocumentExportStatus";
ALTER TYPE "DocumentExportStatus_new" RENAME TO "DocumentExportStatus";
ALTER TABLE "document_exports" ALTER COLUMN "status" SET DEFAULT 'COMPLETED';

-- Optimistic locking and audit request tracing.
ALTER TABLE "curriculum_documents" ADD COLUMN IF NOT EXISTS "revision" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "requestId" TEXT;
CREATE INDEX IF NOT EXISTS "audit_logs_requestId_idx" ON "audit_logs"("requestId");

-- Approval request required assignment and final decision fields.
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "assignedToId" UUID;
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "message" TEXT;
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "decisionNote" TEXT;
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "decidedById" UUID;
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "decidedAt" TIMESTAMP(3);
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "document_approval_requests" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "document_approval_requests" ar
SET "message" = COALESCE(ar."message", ar."note")
WHERE ar."message" IS NULL AND ar."note" IS NOT NULL;

UPDATE "document_approval_requests" ar
SET "decidedAt" = COALESCE(ar."decidedAt", ar."resolvedAt")
WHERE ar."decidedAt" IS NULL AND ar."resolvedAt" IS NOT NULL;

UPDATE "document_approval_requests" ar
SET "assignedToId" = COALESCE(
  ar."assignedToId",
  ar."requestedById",
  (
    SELECT sm."userId"
    FROM "school_memberships" sm
    WHERE sm."schoolId" = ar."schoolId"
      AND sm."status" = 'ACTIVE'
      AND sm."deletedAt" IS NULL
    ORDER BY
      CASE sm."role"
        WHEN 'PRINCIPAL' THEN 1
        WHEN 'SCHOOL_ADMIN' THEN 2
        WHEN 'OWNER' THEN 3
        WHEN 'SUPERVISOR' THEN 4
        ELSE 5
      END,
      sm."createdAt" ASC
    LIMIT 1
  ),
  (SELECT u."id" FROM "users" u ORDER BY u."createdAt" ASC LIMIT 1)
)
WHERE ar."assignedToId" IS NULL;

ALTER TABLE "document_approval_requests" ALTER COLUMN "assignedToId" SET NOT NULL;
CREATE INDEX IF NOT EXISTS "document_approval_requests_assignedToId_idx" ON "document_approval_requests"("assignedToId");
CREATE INDEX IF NOT EXISTS "document_approval_requests_decidedById_idx" ON "document_approval_requests"("decidedById");
ALTER TABLE "document_approval_requests"
  ADD CONSTRAINT "document_approval_requests_assignedToId_fkey"
  FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "document_approval_requests"
  ADD CONSTRAINT "document_approval_requests_decidedById_fkey"
  FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "FileAttachmentCategory" AS ENUM (
  'SUPPORTING_DOCUMENT',
  'REFERENCE',
  'IMAGE',
  'SIGNATURE',
  'EXPORT',
  'OTHER'
);

CREATE TYPE "FileStorageProvider" AS ENUM ('LOCAL');

CREATE TABLE "file_attachments" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "uploadedById" UUID,
  "originalName" TEXT NOT NULL,
  "storedName" TEXT NOT NULL,
  "storageProvider" "FileStorageProvider" NOT NULL DEFAULT 'LOCAL',
  "storageKey" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "checksum" TEXT NOT NULL,
  "category" "FileAttachmentCategory" NOT NULL DEFAULT 'OTHER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "file_attachments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "file_attachments_schoolId_storageKey_key" ON "file_attachments"("schoolId", "storageKey");
CREATE INDEX "file_attachments_schoolId_documentId_deletedAt_idx" ON "file_attachments"("schoolId", "documentId", "deletedAt");
CREATE INDEX "file_attachments_uploadedById_idx" ON "file_attachments"("uploadedById");
ALTER TABLE "file_attachments"
  ADD CONSTRAINT "file_attachments_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "file_attachments"
  ADD CONSTRAINT "file_attachments_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "file_attachments"
  ADD CONSTRAINT "file_attachments_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "export_jobs" (
  "id" UUID NOT NULL,
  "schoolId" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "requestedById" UUID,
  "format" "DocumentExportFormat" NOT NULL,
  "status" "DocumentExportStatus" NOT NULL DEFAULT 'QUEUED',
  "fileAttachmentId" UUID,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "export_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "export_jobs_schoolId_documentId_createdAt_idx" ON "export_jobs"("schoolId", "documentId", "createdAt");
CREATE INDEX "export_jobs_requestedById_idx" ON "export_jobs"("requestedById");
CREATE INDEX "export_jobs_fileAttachmentId_idx" ON "export_jobs"("fileAttachmentId");
ALTER TABLE "export_jobs"
  ADD CONSTRAINT "export_jobs_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "export_jobs"
  ADD CONSTRAINT "export_jobs_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "export_jobs"
  ADD CONSTRAINT "export_jobs_requestedById_fkey"
  FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "export_jobs"
  ADD CONSTRAINT "export_jobs_fileAttachmentId_fkey"
  FOREIGN KEY ("fileAttachmentId") REFERENCES "file_attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "document_comments" (
  "id" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "parentId" UUID,
  "authorId" UUID,
  "content" TEXT NOT NULL,
  "sectionKey" TEXT,
  "isResolved" BOOLEAN NOT NULL DEFAULT false,
  "resolvedById" UUID,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "document_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "document_comments_documentId_parentId_deletedAt_idx" ON "document_comments"("documentId", "parentId", "deletedAt");
CREATE INDEX "document_comments_authorId_idx" ON "document_comments"("authorId");
CREATE INDEX "document_comments_resolvedById_idx" ON "document_comments"("resolvedById");
ALTER TABLE "document_comments"
  ADD CONSTRAINT "document_comments_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_comments"
  ADD CONSTRAINT "document_comments_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "document_comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "document_comments"
  ADD CONSTRAINT "document_comments_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "document_comments"
  ADD CONSTRAINT "document_comments_resolvedById_fkey"
  FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
