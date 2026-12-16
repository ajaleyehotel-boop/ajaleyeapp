BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE role = 'OWNER' AND lower(email) = 'ajeleyehotel@gmail.com')
     AND EXISTS (SELECT 1 FROM "User" WHERE lower(email) = 'ajaleyehotel@gmail.com') THEN
    RAISE EXCEPTION 'The corrected Owner email already belongs to a separate account.';
  END IF;
END $$;

WITH corrected AS (
  UPDATE "User"
  SET email = 'ajaleyehotel@gmail.com',
      "accountRecoveryEmail" = CASE
        WHEN lower("accountRecoveryEmail") = 'ajeleyehotel@gmail.com' THEN 'ajaleyehotel@gmail.com'
        ELSE "accountRecoveryEmail"
      END,
      "passwordVersion" = "passwordVersion" + 1,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE role = 'OWNER' AND lower(email) = 'ajeleyehotel@gmail.com'
  RETURNING id
)
UPDATE "AccountPasswordResetToken"
SET "revokedAt" = CURRENT_TIMESTAMP
WHERE "userId" IN (SELECT id FROM corrected)
  AND "usedAt" IS NULL AND "revokedAt" IS NULL;

COMMIT;
