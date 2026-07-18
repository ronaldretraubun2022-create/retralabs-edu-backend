-- Replace SchoolRole enum safely and map legacy STAFF memberships to OPERATOR.
CREATE TYPE "SchoolRole_new" AS ENUM (
  'OWNER',
  'SCHOOL_ADMIN',
  'PRINCIPAL',
  'TEACHER',
  'OPERATOR',
  'SUPERVISOR',
  'GUEST'
);

ALTER TABLE "school_memberships"
  ALTER COLUMN "role" TYPE "SchoolRole_new"
  USING (
    CASE
      WHEN "role"::text = 'STAFF' THEN 'OPERATOR'
      ELSE "role"::text
    END
  )::"SchoolRole_new";

DROP TYPE "SchoolRole";
ALTER TYPE "SchoolRole_new" RENAME TO "SchoolRole";
