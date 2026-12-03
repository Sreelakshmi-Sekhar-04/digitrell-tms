-- Shipment numbers use the SH- prefix (was TR-). Existing numbers are renamed; the counter is unchanged, so numbers are never reused.
ALTER TABLE "Trip" ALTER COLUMN "number" SET DEFAULT 'SH-' || nextval('trip_number_seq');
UPDATE "Trip" SET "number" = 'SH-' || substring("number" from 4) WHERE "number" LIKE 'TR-%';
UPDATE "Notification" SET "title" = replace("title", 'TR-', 'SH-'), "body" = replace("body", 'TR-', 'SH-') WHERE "title" LIKE '%TR-%' OR "body" LIKE '%TR-%';
