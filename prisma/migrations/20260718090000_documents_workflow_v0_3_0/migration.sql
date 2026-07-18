-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM (
  'CP',
  'ACP',
  'TP',
  'ATP',
  'PROTA',
  'PROSEM',
  'RPP',
  'MODUL',
  'KKTP',
  'ASESMEN',
  'JURNAL_MENGAJAR',
  'DAFTAR_HADIR',
  'REMEDIAL',
  'PENGAYAAN',
  'ANALISIS_MINGGU_EFEKTIF',
  'JADWAL_MENGAJAR',
  'CATATAN_PERKEMBANGAN'
);

-- CreateEnum
CREATE TYPE "DocumentRelationType" AS ENUM (
  'DERIVED_FROM',
  'REFERENCES',
  'CONTAINS',
  'ASSESSES',
  'SCHEDULES'
);

-- CreateEnum replacement for DocumentWorkflowStatus because PostgreSQL cannot remove enum values in-place.
CREATE TYPE "DocumentWorkflowStatus_new" AS ENUM (
  'DRAFT',
  'REVIEW',
  'REVISION',
  'APPROVED',
  'ARCHIVED'
);

-- Drop obsolete table from the previous draft implementation.
DROP TABLE IF EXISTS "teaching_documents";

-- Drop indexes that depend on columns removed or renamed below.
DROP INDEX IF EXISTS "curriculum_documents_schoolId_type_status_deletedAt_idx";
DROP INDEX IF EXISTS "curriculum_documents_schoolId_isActive_idx";
DROP INDEX IF EXISTS "curriculum_documents_schoolId_code_key";
DROP INDEX IF EXISTS "curriculum_documents_schoolId_subjectId_phase_idx";

-- Convert existing curriculum document rows to the final Phase 3 shape.
ALTER TABLE "curriculum_documents" DROP CONSTRAINT IF EXISTS "curriculum_documents_subjectId_fkey";

ALTER TABLE "curriculum_documents"
  ADD COLUMN "teacherId" UUID,
  ADD COLUMN "classroomId" UUID,
  ADD COLUMN "semesterId" UUID,
  ADD COLUMN "educationLevel" "EducationLevel",
  ADD COLUMN "documentType" "DocumentType",
  ADD COLUMN "sequenceNumber" INTEGER,
  ADD COLUMN "status_new" "DocumentWorkflowStatus_new" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "content_new" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "completionPercentage" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "approvedById" UUID,
  ADD COLUMN "approvedAt" TIMESTAMP(3);

UPDATE "curriculum_documents" cd
SET
  "subjectId" = COALESCE(
    cd."subjectId",
    (
      SELECT s."id"
      FROM "subjects" s
      WHERE s."schoolId" = cd."schoolId" AND s."deletedAt" IS NULL
      ORDER BY s."createdAt" ASC
      LIMIT 1
    )
  ),
  "teacherId" = (
    SELECT t."id"
    FROM "teachers" t
    WHERE t."schoolId" = cd."schoolId" AND t."deletedAt" IS NULL
    ORDER BY t."createdAt" ASC
    LIMIT 1
  ),
  "classroomId" = (
    SELECT c."id"
    FROM "classrooms" c
    WHERE c."schoolId" = cd."schoolId"
      AND c."deletedAt" IS NULL
      AND (cd."phase" IS NULL OR c."phase" = cd."phase")
    ORDER BY c."createdAt" ASC
    LIMIT 1
  ),
  "semesterId" = (
    SELECT se."id"
    FROM "semesters" se
    WHERE se."schoolId" = cd."schoolId" AND se."deletedAt" IS NULL AND se."isActive" = true
    ORDER BY se."createdAt" ASC
    LIMIT 1
  ),
  "educationLevel" = (
    SELECT sc."educationLevel"
    FROM "schools" sc
    WHERE sc."id" = cd."schoolId"
  ),
  "documentType" = (
    CASE cd."type"::TEXT
      WHEN 'LEARNING_OUTCOME' THEN 'CP'
      WHEN 'LEARNING_OBJECTIVE' THEN 'TP'
      WHEN 'LEARNING_OBJECTIVE_FLOW' THEN 'ATP'
      WHEN 'SYLLABUS' THEN 'PROTA'
      WHEN 'ASSESSMENT_GUIDE' THEN 'ASESMEN'
      ELSE 'CP'
    END
  )::"DocumentType",
  "status_new" = (
    CASE cd."status"::TEXT
      WHEN 'PUBLISHED' THEN 'APPROVED'
      WHEN 'ARCHIVED' THEN 'ARCHIVED'
      WHEN 'REVIEW' THEN 'REVIEW'
      ELSE 'DRAFT'
    END
  )::"DocumentWorkflowStatus_new",
  "content_new" = CASE
    WHEN cd."content" IS NULL THEN '{}'::JSONB
    ELSE jsonb_build_object('body', cd."content")
  END,
  "completionPercentage" = CASE WHEN cd."status"::TEXT = 'PUBLISHED' THEN 100 ELSE 0 END,
  "approvedById" = CASE WHEN cd."status"::TEXT = 'PUBLISHED' THEN cd."updatedById" ELSE NULL END,
  "approvedAt" = CASE WHEN cd."status"::TEXT = 'PUBLISHED' THEN cd."updatedAt" ELSE NULL END;

UPDATE "curriculum_documents" cd
SET "phase" = COALESCE(
  cd."phase",
  (
    SELECT s."phase"
    FROM "subjects" s
    WHERE s."id" = cd."subjectId"
  ),
  (
    SELECT c."phase"
    FROM "classrooms" c
    WHERE c."id" = cd."classroomId"
  ),
  'E'::"Phase"
);

WITH numbered AS (
  SELECT
    cd."id",
    ROW_NUMBER() OVER (
      PARTITION BY cd."schoolId", cd."documentType", cd."subjectId", cd."phase"
      ORDER BY cd."createdAt", cd."id"
    )::INTEGER AS sequence_number
  FROM "curriculum_documents" cd
)
UPDATE "curriculum_documents" cd
SET
  "sequenceNumber" = numbered.sequence_number,
  "code" = CONCAT(cd."documentType"::TEXT, '-', s."code", '-', cd."phase"::TEXT, '-', LPAD(numbered.sequence_number::TEXT, 2, '0'))
FROM numbered
JOIN "subjects" s ON true
WHERE numbered."id" = cd."id" AND s."id" = cd."subjectId";

ALTER TABLE "curriculum_documents"
  DROP COLUMN "description",
  DROP COLUMN "grade",
  DROP COLUMN "isActive",
  DROP COLUMN "type",
  DROP COLUMN "status",
  DROP COLUMN "content";

ALTER TABLE "curriculum_documents" RENAME COLUMN "status_new" TO "status";
ALTER TABLE "curriculum_documents" RENAME COLUMN "content_new" TO "content";

ALTER TABLE "curriculum_documents"
  ALTER COLUMN "subjectId" SET NOT NULL,
  ALTER COLUMN "educationLevel" SET NOT NULL,
  ALTER COLUMN "phase" SET NOT NULL,
  ALTER COLUMN "documentType" SET NOT NULL,
  ALTER COLUMN "sequenceNumber" SET NOT NULL;

DROP TYPE "DocumentWorkflowStatus";
ALTER TYPE "DocumentWorkflowStatus_new" RENAME TO "DocumentWorkflowStatus";

-- CreateTable
CREATE TABLE "document_relations" (
  "id" UUID NOT NULL,
  "sourceDocumentId" UUID NOT NULL,
  "targetDocumentId" UUID NOT NULL,
  "relationType" "DocumentRelationType" NOT NULL,
  "sequence" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "document_relations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_status_histories" (
  "id" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "fromStatus" "DocumentWorkflowStatus",
  "toStatus" "DocumentWorkflowStatus" NOT NULL,
  "changedById" UUID,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "document_status_histories_pkey" PRIMARY KEY ("id")
);

INSERT INTO "document_status_histories" (
  "id",
  "documentId",
  "fromStatus",
  "toStatus",
  "changedById",
  "reason",
  "createdAt"
)
SELECT
  gen_random_uuid(),
  cd."id",
  NULL,
  cd."status",
  cd."updatedById",
  'Migrasi dokumen Phase 3 final.',
  CURRENT_TIMESTAMP
FROM "curriculum_documents" cd;

-- CreateIndex
CREATE UNIQUE INDEX "curriculum_documents_schoolId_code_key" ON "curriculum_documents"("schoolId", "code");
CREATE UNIQUE INDEX "curriculum_documents_schoolId_documentType_subjectId_phase_sequenceNumber_key" ON "curriculum_documents"("schoolId", "documentType", "subjectId", "phase", "sequenceNumber");
CREATE INDEX "curriculum_documents_schoolId_documentType_status_deletedAt_idx" ON "curriculum_documents"("schoolId", "documentType", "status", "deletedAt");
CREATE INDEX "curriculum_documents_schoolId_teacherId_idx" ON "curriculum_documents"("schoolId", "teacherId");
CREATE INDEX "curriculum_documents_schoolId_subjectId_phase_idx" ON "curriculum_documents"("schoolId", "subjectId", "phase");
CREATE INDEX "curriculum_documents_schoolId_classroomId_idx" ON "curriculum_documents"("schoolId", "classroomId");
CREATE INDEX "curriculum_documents_schoolId_academicYearId_semesterId_idx" ON "curriculum_documents"("schoolId", "academicYearId", "semesterId");
CREATE INDEX "curriculum_documents_schoolId_educationLevel_idx" ON "curriculum_documents"("schoolId", "educationLevel");
CREATE UNIQUE INDEX "document_relations_sourceDocumentId_targetDocumentId_relationType_key" ON "document_relations"("sourceDocumentId", "targetDocumentId", "relationType");
CREATE INDEX "document_relations_sourceDocumentId_sequence_idx" ON "document_relations"("sourceDocumentId", "sequence");
CREATE INDEX "document_relations_targetDocumentId_relationType_idx" ON "document_relations"("targetDocumentId", "relationType");
CREATE INDEX "document_status_histories_documentId_createdAt_idx" ON "document_status_histories"("documentId", "createdAt");
CREATE INDEX "document_status_histories_changedById_idx" ON "document_status_histories"("changedById");

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "teachers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_classroomId_fkey" FOREIGN KEY ("classroomId") REFERENCES "classrooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "semesters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "document_relations" ADD CONSTRAINT "document_relations_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_relations" ADD CONSTRAINT "document_relations_targetDocumentId_fkey" FOREIGN KEY ("targetDocumentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_status_histories" ADD CONSTRAINT "document_status_histories_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "curriculum_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_status_histories" ADD CONSTRAINT "document_status_histories_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Drop old draft enums after all dependent columns/tables are gone.
DROP TYPE IF EXISTS "CurriculumDocumentType";
DROP TYPE IF EXISTS "TeachingDocumentType";
