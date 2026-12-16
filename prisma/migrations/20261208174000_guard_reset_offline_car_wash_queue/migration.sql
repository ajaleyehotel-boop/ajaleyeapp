CREATE FUNCTION "rejectClearedOfflineCarWashEntry"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "AuditLog" AS cutoff
    WHERE cutoff."propertyId" = NEW."propertyId"
      AND cutoff."module" = 'Car Wash'
      AND cutoff."action" = 'RESET_OFFLINE_TEST_QUEUE'
      AND cutoff."status" = 'Success'
      AND (NEW."after"->>'offlineRecordedAt')::timestamptz <= cutoff."createdAt" AT TIME ZONE 'UTC'
  ) THEN
    RAISE EXCEPTION 'This offline Car Wash test entry was cleared.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "reject_cleared_offline_car_wash_entry"
BEFORE INSERT ON "AuditLog"
FOR EACH ROW
WHEN (NEW."module" = 'Car Wash' AND NEW."after" ? 'offlineRecordedAt')
EXECUTE FUNCTION "rejectClearedOfflineCarWashEntry"();
