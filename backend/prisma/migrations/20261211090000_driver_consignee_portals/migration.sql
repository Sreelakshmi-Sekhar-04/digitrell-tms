-- Driver and consignee portals with role-based access (docs/portals/PLAN.md). Additive only:
-- new Consignee master, driver assignment history, consignee delivery confirmation, portal logins on User,
-- driver-reported exception fields. Existing statuses and rows are unchanged.

-- Consignee IDs CN-1001, CN-1002, ... (never reused).
CREATE SEQUENCE IF NOT EXISTS "consignee_number_seq" START 1001;

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "email" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "consigneeId" TEXT;

-- AlterTable
ALTER TABLE "TripException" ADD COLUMN     "location" TEXT,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "reportedById" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CARRIER';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "consigneeId" TEXT,
ADD COLUMN     "driverId" TEXT;

-- CreateTable
CREATE TABLE "Consignee" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT 'CN-' || nextval('consignee_number_seq'),
    "shipperId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "altPhone" TEXT,
    "line1" TEXT,
    "line2" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT NOT NULL DEFAULT 'India',
    "postalCode" TEXT,
    "deliveryNotes" TEXT,
    "defaultAddressId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Consignee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverAssignment" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "truckNumber" TEXT,
    "assignedById" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,

    CONSTRAINT "DriverAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryConfirmation" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "consigneeId" TEXT NOT NULL,
    "confirmedById" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "receivedQty" INTEGER,
    "shortQty" INTEGER NOT NULL DEFAULT 0,
    "damagedQty" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Consignee_number_key" ON "Consignee"("number");

-- CreateIndex
CREATE INDEX "Consignee_shipperId_idx" ON "Consignee"("shipperId");

-- CreateIndex
CREATE UNIQUE INDEX "Consignee_shipperId_nameKey_key" ON "Consignee"("shipperId", "nameKey");

-- CreateIndex
CREATE INDEX "DriverAssignment_tripId_idx" ON "DriverAssignment"("tripId");

-- CreateIndex
CREATE INDEX "DriverAssignment_driverId_endedAt_idx" ON "DriverAssignment"("driverId", "endedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryConfirmation_tripId_key" ON "DeliveryConfirmation"("tripId");

-- CreateIndex
CREATE INDEX "DeliveryConfirmation_consigneeId_idx" ON "DeliveryConfirmation"("consigneeId");

-- CreateIndex
CREATE INDEX "Trip_consigneeId_idx" ON "Trip"("consigneeId");

-- CreateIndex
CREATE INDEX "Trip_driverId_idx" ON "Trip"("driverId");

-- CreateIndex
CREATE UNIQUE INDEX "User_driverId_key" ON "User"("driverId");

-- CreateIndex
CREATE INDEX "User_consigneeId_idx" ON "User"("consigneeId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consignee" ADD CONSTRAINT "Consignee_shipperId_fkey" FOREIGN KEY ("shipperId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consignee" ADD CONSTRAINT "Consignee_defaultAddressId_fkey" FOREIGN KEY ("defaultAddressId") REFERENCES "Address"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverAssignment" ADD CONSTRAINT "DriverAssignment_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverAssignment" ADD CONSTRAINT "DriverAssignment_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryConfirmation" ADD CONSTRAINT "DeliveryConfirmation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryConfirmation" ADD CONSTRAINT "DeliveryConfirmation_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Assignment history starts with the driver already on each live trip.
INSERT INTO "DriverAssignment" ("id", "tripId", "driverId", "truckNumber", "assignedById", "assignedAt")
SELECT 'da_' || "id", "id", "driverId", "truckNumber", 'system', COALESCE("lastUpdateAt", "updatedAt")
FROM "Trip"
WHERE "driverId" IS NOT NULL AND EXISTS (SELECT 1 FROM "Driver" d WHERE d."id" = "Trip"."driverId");
