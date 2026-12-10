-- Truck type and body type master data, and the body type on a shipment.
-- The truckType text columns (Lane, Truck, RateCardLine, CarrierRate, Trip, Quote) are unchanged: TruckType.name
-- holds the same values, so existing rows keep their meaning and no foreign key has to be rewritten.

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN "bodyType" TEXT;

-- CreateTable
CREATE TABLE "TruckType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "capacityMinKg" INTEGER,
    "capacityMaxKg" INTEGER,
    "capacityNote" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TruckType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BodyType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BodyType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TruckType_name_key" ON "TruckType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "BodyType_name_key" ON "BodyType"("name");

-- Initial master data, so every database has the lists after `prisma migrate deploy`.
-- The same rows live in prisma/master-data.ts (npm run seed:masters), which is safe to run again.
INSERT INTO "TruckType" ("id", "name", "label", "capacityMinKg", "capacityMaxKg", "capacityNote", "sortOrder") VALUES
  ('tt_14ft', '14ft', '14 ft', NULL, NULL, NULL, 10),
  ('tt_17ft', '17ft', '17 ft', NULL, NULL, NULL, 20),
  ('tt_19ft', '19ft', '19 ft (Eicher)', 7000, 7000, NULL, 30),
  ('tt_20ft_sxl', '20ft SXL', '20 ft SXL', NULL, NULL, NULL, 40),
  ('tt_22ft', '22ft', '22 ft', NULL, NULL, NULL, 50),
  ('tt_22ft_container', '22 ft Container', '22 ft Container', 10000, 10000, NULL, 55),
  ('tt_24ft', '24ft', '24 ft', NULL, NULL, NULL, 60),
  ('tt_32ft_sxl', '32ft SXL', '32 ft SXL', 7000, 9000, NULL, 70),
  ('tt_32ft_mxl', '32ft MXL', '32 ft MXL', 15000, 18000, NULL, 80),
  ('tt_12_wheel_open', '12-Wheel Open', '12-Wheel Open', 25000, 25000, NULL, 90),
  ('tt_40ft_trailer', '40 ft Trailer', '40 ft Trailer', 25000, 32000, NULL, 100),
  ('tt_20ft_iso', '20 ft ISO Container (EXIM)', '20 ft ISO Container (EXIM)', NULL, NULL, 'Based on configuration', 110),
  ('tt_40ft_iso', '40 ft ISO Container (EXIM)', '40 ft ISO Container (EXIM)', NULL, NULL, 'Based on configuration', 120)
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "BodyType" ("id", "name", "sortOrder") VALUES
  ('bt_open', 'Open', 10),
  ('bt_closed_body', 'Closed Body', 20),
  ('bt_container', 'Container', 30),
  ('bt_box_body', 'Box Body', 40),
  ('bt_reefer', 'Reefer', 50),
  ('bt_flatbed', 'Flatbed', 60),
  ('bt_platform', 'Platform', 70),
  ('bt_trailer', 'Trailer', 80),
  ('bt_tipper', 'Tipper', 90),
  ('bt_tanker', 'Tanker', 100)
ON CONFLICT ("name") DO NOTHING;
