BEGIN;

CREATE FUNCTION capitalize_person_name(input TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT regexp_replace(
    coalesce(string_agg(
      upper(left(part, 1)) || substr(part, 2), '' ORDER BY ordinal
    ), ''),
    '^[[:space:]]+|[[:space:]]+$', '', 'g'
  )
  FROM regexp_split_to_table(normalize(input), '(?<![[:alnum:]])(?=[[:alpha:]])')
    WITH ORDINALITY AS words(part, ordinal);
$$;

DO $$
BEGIN
  IF capitalize_person_name('  jumoke bello  ') <> 'Jumoke Bello'
    OR capitalize_person_name('mary-jane o''neill') <> 'Mary-Jane O''Neill'
    OR capitalize_person_name('àníké McDonald') <> 'Àníké McDonald' THEN
    RAISE EXCEPTION 'Name capitalization did not produce the expected result';
  END IF;
END;
$$;

CREATE FUNCTION capitalize_person_name_column() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW := jsonb_populate_record(NEW, jsonb_build_object(
    TG_ARGV[0], capitalize_person_name(to_jsonb(NEW) ->> TG_ARGV[0])
  ));
  RETURN NEW;
END;
$$;

CREATE TRIGGER user_capitalize_name
  BEFORE INSERT OR UPDATE OF name ON "User"
  FOR EACH ROW EXECUTE FUNCTION capitalize_person_name_column('name');
CREATE TRIGGER guest_capitalize_name
  BEFORE INSERT OR UPDATE OF name ON "Guest"
  FOR EACH ROW EXECUTE FUNCTION capitalize_person_name_column('name');
CREATE TRIGGER hall_capitalize_client_name
  BEFORE INSERT OR UPDATE OF "clientName" ON "HallBooking"
  FOR EACH ROW EXECUTE FUNCTION capitalize_person_name_column('clientName');
CREATE TRIGGER laundry_capitalize_guest_name
  BEFORE INSERT OR UPDATE OF "guestName" ON "LaundryOrder"
  FOR EACH ROW EXECUTE FUNCTION capitalize_person_name_column('guestName');
CREATE TRIGGER debt_capitalize_customer_name
  BEFORE INSERT OR UPDATE OF "customerName" ON "OrderDebt"
  FOR EACH ROW EXECUTE FUNCTION capitalize_person_name_column('customerName');

UPDATE "User" SET name = capitalize_person_name(name)
  WHERE name IS DISTINCT FROM capitalize_person_name(name);
UPDATE "Guest" SET name = capitalize_person_name(name)
  WHERE name IS DISTINCT FROM capitalize_person_name(name);
UPDATE "HallBooking" SET "clientName" = capitalize_person_name("clientName")
  WHERE "clientName" IS DISTINCT FROM capitalize_person_name("clientName");
UPDATE "LaundryOrder" SET "guestName" = capitalize_person_name("guestName")
  WHERE "guestName" IS DISTINCT FROM capitalize_person_name("guestName");
UPDATE "OrderDebt" SET "customerName" = capitalize_person_name("customerName")
  WHERE "customerName" IS DISTINCT FROM capitalize_person_name("customerName");

COMMIT;
