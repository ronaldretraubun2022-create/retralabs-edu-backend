/*
  Warnings:

  - You are about to drop the column `schoolMembershipId` on the `curriculum_documents` table. All the data in the column will be lost.
  - You are about to drop the column `schoolMembershipId` on the `teaching_documents` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "curriculum_documents" DROP CONSTRAINT "curriculum_documents_schoolMembershipId_fkey";

-- DropForeignKey
ALTER TABLE "teaching_documents" DROP CONSTRAINT "teaching_documents_schoolMembershipId_fkey";

-- AlterTable
ALTER TABLE "curriculum_documents" DROP COLUMN "schoolMembershipId";

-- AlterTable
ALTER TABLE "teaching_documents" DROP COLUMN "schoolMembershipId";
