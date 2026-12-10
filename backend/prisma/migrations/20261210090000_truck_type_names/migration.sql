-- Truck type names follow the list on main ('22ft container', '12-wheel open', '40ft trailer', '20ft ISO container',
-- '40ft ISO container'); labels stay as they are. Rows already saved with the earlier names are renamed too.
-- The older types (14ft, 17ft, 20ft SXL, 22ft, 24ft) stay in the table but are no longer offered for new records;
-- a record that already holds one keeps it. Safe to run on a database where some names already match.

CREATE TEMP TABLE "_truck_rename" ("old" TEXT PRIMARY KEY, "new" TEXT NOT NULL);
INSERT INTO "_truck_rename" ("old", "new") VALUES
  ('22 ft Container', '22ft container'),
  ('12-Wheel Open', '12-wheel open'),
  ('40 ft Trailer', '40ft trailer'),
  ('20 ft ISO Container (EXIM)', '20ft ISO container'),
  ('40 ft ISO Container (EXIM)', '40ft ISO container');

-- The master rows (skipped when a row with the new name already exists).
UPDATE "TruckType" t SET "name" = r."new"
FROM "_truck_rename" r
WHERE t."name" = r."old" AND NOT EXISTS (SELECT 1 FROM "TruckType" x WHERE x."name" = r."new");

-- Records that store the name. Unique keys on Lane and RateCardLine include the truck type, so a row is
-- renamed only when no row with the new name exists for the same key.
UPDATE "Lane" l SET "truckType" = r."new"
FROM "_truck_rename" r
WHERE l."truckType" = r."old"
  AND NOT EXISTS (
    SELECT 1 FROM "Lane" x
    WHERE x."shipperId" = l."shipperId" AND x."origin" = l."origin" AND x."destination" = l."destination" AND x."truckType" = r."new"
  );
UPDATE "RateCardLine" l SET "truckType" = r."new"
FROM "_truck_rename" r
WHERE l."truckType" = r."old"
  AND NOT EXISTS (
    SELECT 1 FROM "RateCardLine" x
    WHERE x."rateCardId" = l."rateCardId" AND x."origin" = l."origin" AND x."destination" = l."destination" AND x."truckType" = r."new"
  );
UPDATE "Truck" t SET "truckType" = r."new" FROM "_truck_rename" r WHERE t."truckType" = r."old";
UPDATE "CarrierRate" c SET "truckType" = r."new" FROM "_truck_rename" r WHERE c."truckType" = r."old";
UPDATE "Trip" t SET "truckType" = r."new" FROM "_truck_rename" r WHERE t."truckType" = r."old";
UPDATE "Quote" q SET "truckTypeOffered" = r."new" FROM "_truck_rename" r WHERE q."truckTypeOffered" = r."old";

DROP TABLE "_truck_rename";

-- Older types: kept for existing records, not offered for new ones.
UPDATE "TruckType" SET "isActive" = false WHERE "name" IN ('14ft', '17ft', '20ft SXL', '22ft', '24ft');
