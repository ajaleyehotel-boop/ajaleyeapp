BEGIN;
ALTER TABLE "AuditLog" ADD COLUMN "actorName" TEXT, ADD COLUMN "actorRole" "Role";

CREATE FUNCTION snapshot_audit_actor() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  SELECT u.name, u.role INTO NEW."actorName", NEW."actorRole"
  FROM "User" u WHERE u.id = NEW."userId" AND u."propertyId" = NEW."propertyId";
  RETURN NEW;
END;
$$;

CREATE TRIGGER snapshot_audit_actor_before_insert
BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION snapshot_audit_actor();

COMMIT;
