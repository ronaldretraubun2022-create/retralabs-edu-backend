-- Backend Phase 4 acceptance audit fixes.
-- Keep at most one active approval request per document before adding the race-safe partial index.

WITH ranked_pending AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "schoolId", "documentId"
      ORDER BY "requestedAt" ASC, "id" ASC
    ) AS row_number
  FROM "document_approval_requests"
  WHERE "status" = 'PENDING'
)
UPDATE "document_approval_requests" AS approval
SET
  "status" = 'CANCELLED',
  "decisionNote" = COALESCE(
    approval."decisionNote",
    'Auto-cancelled duplicate pending approval request during v0.4.0 migration.'
  ),
  "decidedAt" = COALESCE(approval."decidedAt", CURRENT_TIMESTAMP),
  "resolvedAt" = COALESCE(approval."resolvedAt", CURRENT_TIMESTAMP)
FROM ranked_pending
WHERE approval."id" = ranked_pending."id"
  AND ranked_pending.row_number > 1;

CREATE UNIQUE INDEX IF NOT EXISTS "document_approval_requests_one_pending_per_document_idx"
  ON "document_approval_requests"("schoolId", "documentId")
  WHERE "status" = 'PENDING';
