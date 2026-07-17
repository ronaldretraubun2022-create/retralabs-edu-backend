-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "EducationLevel" AS ENUM ('SD', 'SMP', 'SMA', 'SMK');

-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "TeacherType" AS ENUM ('CLASS_TEACHER', 'SUBJECT_TEACHER', 'COUNSELOR', 'VOCATIONAL_TEACHER');

-- CreateEnum
CREATE TYPE "EmploymentStatus" AS ENUM ('CIVIL_SERVANT', 'PPPK', 'PERMANENT', 'CONTRACT', 'HONORARY');

-- CreateEnum
CREATE TYPE "SubjectCategory" AS ENUM ('REQUIRED', 'ELECTIVE', 'LOCAL_CONTENT', 'VOCATIONAL', 'PROJECT');

-- CreateEnum
CREATE TYPE "Phase" AS ENUM ('A', 'B', 'C', 'D', 'E', 'F');

-- CreateEnum
CREATE TYPE "SemesterType" AS ENUM ('ODD', 'EVEN');

-- CreateTable
CREATE TABLE "schools" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "npsn" TEXT,
    "educationLevel" "EducationLevel" NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "address" TEXT,
    "village" TEXT,
    "district" TEXT,
    "regency" TEXT,
    "province" TEXT,
    "postalCode" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "logoUrl" TEXT,
    "principalName" TEXT,
    "principalEmployeeNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teachers" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "employeeNumber" TEXT,
    "nationalTeacherNumber" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "gender" "Gender",
    "employmentStatus" "EmploymentStatus",
    "teacherType" "TeacherType" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "teachers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "educationLevel" "EducationLevel" NOT NULL,
    "category" "SubjectCategory" NOT NULL,
    "phase" "Phase",
    "isLocalContent" BOOLEAN NOT NULL DEFAULT false,
    "isElective" BOOLEAN NOT NULL DEFAULT false,
    "isVocational" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classrooms" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "phase" "Phase" NOT NULL,
    "educationLevel" "EducationLevel" NOT NULL,
    "homeroomTeacherId" UUID,
    "expertiseField" TEXT,
    "expertiseProgram" TEXT,
    "expertiseConcentration" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "classrooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_years" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semesters" (
    "id" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "type" "SemesterType" NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "semesters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "schools_code_key" ON "schools"("code");

-- CreateIndex
CREATE UNIQUE INDEX "schools_npsn_key" ON "schools"("npsn");

-- CreateIndex
CREATE INDEX "schools_educationLevel_idx" ON "schools"("educationLevel");

-- CreateIndex
CREATE INDEX "schools_deletedAt_idx" ON "schools"("deletedAt");

-- CreateIndex
CREATE INDEX "teachers_schoolId_deletedAt_idx" ON "teachers"("schoolId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "teachers_schoolId_employeeNumber_key" ON "teachers"("schoolId", "employeeNumber");

-- CreateIndex
CREATE INDEX "subjects_schoolId_educationLevel_phase_idx" ON "subjects"("schoolId", "educationLevel", "phase");

-- CreateIndex
CREATE INDEX "subjects_schoolId_deletedAt_idx" ON "subjects"("schoolId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "subjects_schoolId_code_key" ON "subjects"("schoolId", "code");

-- CreateIndex
CREATE INDEX "classrooms_schoolId_educationLevel_phase_idx" ON "classrooms"("schoolId", "educationLevel", "phase");

-- CreateIndex
CREATE INDEX "classrooms_schoolId_deletedAt_idx" ON "classrooms"("schoolId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "classrooms_schoolId_code_key" ON "classrooms"("schoolId", "code");

-- CreateIndex
CREATE INDEX "academic_years_schoolId_isActive_idx" ON "academic_years"("schoolId", "isActive");

-- CreateIndex
CREATE INDEX "academic_years_schoolId_deletedAt_idx" ON "academic_years"("schoolId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "academic_years_schoolId_name_key" ON "academic_years"("schoolId", "name");

-- CreateIndex
CREATE INDEX "semesters_schoolId_isActive_idx" ON "semesters"("schoolId", "isActive");

-- CreateIndex
CREATE INDEX "semesters_schoolId_deletedAt_idx" ON "semesters"("schoolId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "semesters_academicYearId_type_key" ON "semesters"("academicYearId", "type");

-- AddForeignKey
ALTER TABLE "teachers" ADD CONSTRAINT "teachers_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classrooms" ADD CONSTRAINT "classrooms_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classrooms" ADD CONSTRAINT "classrooms_homeroomTeacherId_fkey" FOREIGN KEY ("homeroomTeacherId") REFERENCES "teachers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_years" ADD CONSTRAINT "academic_years_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semesters" ADD CONSTRAINT "semesters_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
