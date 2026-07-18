-- CreateEnum
CREATE TYPE "CurriculumDocumentType" AS ENUM ('SCHOOL_CURRICULUM', 'LEARNING_OUTCOME', 'LEARNING_OBJECTIVE', 'LEARNING_OBJECTIVE_FLOW', 'SYLLABUS', 'ASSESSMENT_GUIDE');

-- CreateEnum
CREATE TYPE "TeachingDocumentType" AS ENUM ('TEACHING_MODULE', 'LESSON_PLAN', 'WORKSHEET', 'ASSESSMENT_RUBRIC', 'MATERIAL', 'PROJECT_MODULE');

-- CreateEnum
CREATE TYPE "DocumentWorkflowStatus" AS ENUM ('DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "curriculum_documents" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID,
    "subjectId" UUID,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "CurriculumDocumentType" NOT NULL,
    "phase" "Phase",
    "grade" TEXT,
    "description" TEXT,
    "content" TEXT,
    "status" "DocumentWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "schoolMembershipId" UUID,

    CONSTRAINT "curriculum_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teaching_documents" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID,
    "semesterId" UUID,
    "subjectId" UUID NOT NULL,
    "classroomId" UUID,
    "teacherId" UUID,
    "curriculumDocumentId" UUID,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "TeachingDocumentType" NOT NULL,
    "phase" "Phase",
    "grade" TEXT,
    "meetingNumber" INTEGER,
    "meetingCount" INTEGER,
    "allocationMinutes" INTEGER,
    "objectives" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "materials" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "learningActivities" TEXT,
    "assessmentPlan" TEXT,
    "notes" TEXT,
    "status" "DocumentWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "schoolMembershipId" UUID,

    CONSTRAINT "teaching_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "curriculum_documents_schoolId_type_status_deletedAt_idx" ON "curriculum_documents"("schoolId", "type", "status", "deletedAt");

-- CreateIndex
CREATE INDEX "curriculum_documents_schoolId_academicYearId_idx" ON "curriculum_documents"("schoolId", "academicYearId");

-- CreateIndex
CREATE INDEX "curriculum_documents_schoolId_subjectId_phase_idx" ON "curriculum_documents"("schoolId", "subjectId", "phase");

-- CreateIndex
CREATE INDEX "curriculum_documents_schoolId_isActive_idx" ON "curriculum_documents"("schoolId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "curriculum_documents_schoolId_code_key" ON "curriculum_documents"("schoolId", "code");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_type_status_deletedAt_idx" ON "teaching_documents"("schoolId", "type", "status", "deletedAt");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_academicYearId_semesterId_idx" ON "teaching_documents"("schoolId", "academicYearId", "semesterId");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_subjectId_phase_idx" ON "teaching_documents"("schoolId", "subjectId", "phase");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_classroomId_idx" ON "teaching_documents"("schoolId", "classroomId");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_teacherId_idx" ON "teaching_documents"("schoolId", "teacherId");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_curriculumDocumentId_idx" ON "teaching_documents"("schoolId", "curriculumDocumentId");

-- CreateIndex
CREATE INDEX "teaching_documents_schoolId_isActive_idx" ON "teaching_documents"("schoolId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "teaching_documents_schoolId_code_key" ON "teaching_documents"("schoolId", "code");

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "curriculum_documents" ADD CONSTRAINT "curriculum_documents_schoolMembershipId_fkey" FOREIGN KEY ("schoolMembershipId") REFERENCES "school_memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "semesters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_classroomId_fkey" FOREIGN KEY ("classroomId") REFERENCES "classrooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "teachers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_curriculumDocumentId_fkey" FOREIGN KEY ("curriculumDocumentId") REFERENCES "curriculum_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_documents" ADD CONSTRAINT "teaching_documents_schoolMembershipId_fkey" FOREIGN KEY ("schoolMembershipId") REFERENCES "school_memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;
