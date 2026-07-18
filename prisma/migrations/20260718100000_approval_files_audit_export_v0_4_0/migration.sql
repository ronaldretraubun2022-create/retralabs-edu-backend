-- CreateEnum
CREATE TYPE "DocumentApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DocumentApprovalDecision" AS ENUM ('APPROVE', 'REJECT', 'REQUEST_REVISION');

-- CreateEnum
CREATE TYPE "DocumentExportFormat" AS ENUM ('JSON', 'MARKDOWN');

-- CreateEnum
CREATE TYPE "DocumentExportStatus" AS ENUM ('READY');

-- CreateTable
CREATE TABLE "document_versions" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" "DocumentWorkflowStatus" NOT NULL,
    "content" JSONB NOT NULL DEFAULT '{}',
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "changeSummary" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_files" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "checksum" TEXT,
    "uploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "document_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_exports" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "format" "DocumentExportFormat" NOT NULL,
    "status" "DocumentExportStatus" NOT NULL DEFAULT 'READY',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "generatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_exports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_approval_requests" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "requestedById" UUID,
    "status" "DocumentApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "document_approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_approval_decisions" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "approvalRequestId" UUID NOT NULL,
    "decidedById" UUID,
    "decision" "DocumentApprovalDecision" NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_approval_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "schoolId" UUID,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_documentId_versionNumber_key" ON "document_versions"("documentId", "versionNumber");

-- CreateIndex
CREATE INDEX "document_versions_schoolId_documentId_createdAt_idx" ON "document_versions"("schoolId", "documentId", "createdAt");

-- CreateIndex
CREATE INDEX "document_versions_createdById_idx" ON "document_versions"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "document_files_schoolId_storageKey_key" ON "document_files"("schoolId", "storageKey");

-- CreateIndex
CREATE INDEX "document_files_schoolId_documentId_deletedAt_idx" ON "document_files"("schoolId", "documentId", "deletedAt");

-- CreateIndex
CREATE INDEX "document_files_uploadedById_idx" ON "document_files"("uploadedById");

-- CreateIndex
CREATE INDEX "document_exports_schoolId_documentId_createdAt_idx" ON "document_exports"("schoolId", "documentId", "createdAt");

-- CreateIndex
CREATE INDEX "document_exports_generatedById_idx" ON "document_exports"("generatedById");

-- CreateIndex
CREATE INDEX "document_approval_requests_schoolId_status_requestedAt_idx" ON "document_approval_requests"("schoolId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "document_approval_requests_documentId_status_idx" ON "document_approval_requests"("documentId", "status");

-- CreateIndex
CREATE INDEX "document_approval_requests_requestedById_idx" ON "document_approval_requests"("requestedById");

-- CreateIndex
CREATE INDEX "document_approval_decisions_schoolId_documentId_createdAt_idx" ON "document_approval_decisions"("schoolId", "documentId", "createdAt");

-- CreateIndex
CREATE INDEX "document_approval_decisions_approvalRequestId_createdAt_idx" ON "document_approval_decisions"("approvalRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "document_approval_decisions_decidedById_idx" ON "document_approval_decisions"("decidedById");

-- CreateIndex
CREATE INDEX "audit_logs_schoolId_createdAt_idx" ON "audit_logs"("schoolId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_action_entityType_idx" ON "audit_logs"("action", "entityType");

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_exports" ADD CONSTRAINT "document_exports_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_exports" ADD CONSTRAINT "document_exports_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_exports" ADD CONSTRAINT "document_exports_generatedById_fkey" FOREIGN KEY ("generatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_requests" ADD CONSTRAINT "document_approval_requests_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_requests" ADD CONSTRAINT "document_approval_requests_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_requests" ADD CONSTRAINT "document_approval_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_decisions" ADD CONSTRAINT "document_approval_decisions_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_decisions" ADD CONSTRAINT "document_approval_decisions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_decisions" ADD CONSTRAINT "document_approval_decisions_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "document_approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_approval_decisions" ADD CONSTRAINT "document_approval_decisions_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
