-- Align the existing Phase 1-6 database with the current Prisma datamodel.
-- This migration is intentionally non-destructive for table data.

-- The retired REJECT decision is no longer valid in application code.
-- Do not guess a data mapping. Block the migration if any existing row still uses it.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "document_approval_decisions"
    WHERE "decision"::text = 'REJECT'
  ) THEN
    RAISE EXCEPTION 'Cannot remove DocumentApprovalDecision.REJECT while document_approval_decisions rows still use it. Resolve those rows to APPROVE or REQUEST_REVISION before migrating.';
  END IF;
END $$;

-- Prisma @@unique([schoolId, idempotencyKey]) permits multiple NULL keys on PostgreSQL,
-- but non-null duplicates must be rejected before replacing the old partial index.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT "schoolId", "idempotencyKey", COUNT(*) AS duplicate_count
      FROM "ai_generation_jobs"
      WHERE "idempotencyKey" IS NOT NULL
      GROUP BY "schoolId", "idempotencyKey"
      HAVING COUNT(*) > 1
    ) duplicate_ai_idempotency
  ) THEN
    RAISE EXCEPTION 'Cannot create ai_generation_jobs schoolId/idempotencyKey unique index because duplicate non-null keys exist.';
  END IF;
END $$;

-- Remove legacy database defaults so Prisma @updatedAt is the single source of truth.
ALTER TABLE "ai_prompt_templates" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "document_approval_requests" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "document_comments" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "export_jobs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- Rebuild the approval decision enum without the retired REJECT variant.
ALTER TYPE "DocumentApprovalDecision" RENAME TO "DocumentApprovalDecision_old";
CREATE TYPE "DocumentApprovalDecision" AS ENUM ('APPROVE', 'REQUEST_REVISION');
ALTER TABLE "document_approval_decisions"
  ALTER COLUMN "decision" TYPE "DocumentApprovalDecision"
  USING ("decision"::text::"DocumentApprovalDecision");
DROP TYPE "DocumentApprovalDecision_old";

-- Replace the old partial unique index with the exact Prisma unique index.
DROP INDEX IF EXISTS "ai_generation_jobs_schoolId_idempotencyKey_key";
CREATE UNIQUE INDEX "ai_generation_jobs_schoolId_idempotencyKey_key"
  ON "ai_generation_jobs"("schoolId", "idempotencyKey");

-- Keep the existing academic-year lookup index represented in Prisma for query performance.
CREATE INDEX IF NOT EXISTS "curriculum_documents_schoolId_academicYearId_idx"
  ON "curriculum_documents"("schoolId", "academicYearId");

-- Rename legacy truncated index names to stable explicit names used by schema.prisma.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'curriculum_documents_schoolId_documentType_subjectId_phase_sequ'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'curriculum_documents_school_doc_type_subject_phase_seq_key'
  ) THEN
    ALTER INDEX "curriculum_documents_schoolId_documentType_subjectId_phase_sequ"
      RENAME TO "curriculum_documents_school_doc_type_subject_phase_seq_key";
  ELSIF EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'curriculum_documents_schoolId_documentType_subjectId_phase_sequ'
  ) THEN
    DROP INDEX "curriculum_documents_schoolId_documentType_subjectId_phase_sequ";
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'document_relations_sourceDocumentId_targetDocumentId_relationTy'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'document_relations_source_target_type_key'
  ) THEN
    ALTER INDEX "document_relations_sourceDocumentId_targetDocumentId_relationTy"
      RENAME TO "document_relations_source_target_type_key";
  ELSIF EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'document_relations_sourceDocumentId_targetDocumentId_relationTy'
  ) THEN
    DROP INDEX "document_relations_sourceDocumentId_targetDocumentId_relationTy";
  END IF;
END $$;
