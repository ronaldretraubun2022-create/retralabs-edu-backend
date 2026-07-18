-- Backend Phase 6A frontend integration support.

ALTER TABLE "payment_transactions" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
CREATE INDEX IF NOT EXISTS "payment_transactions_schoolId_idempotencyKey_idx"
  ON "payment_transactions"("schoolId", "idempotencyKey");
