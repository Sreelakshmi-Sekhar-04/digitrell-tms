-- Consignee master, consignee receipts, driver and consignee logins, driver field reports.
CREATE SEQUENCE IF NOT EXISTS "consignee_code_seq" START 1001;

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "consigneeId" TEXT;

-- AlterTable
ALTER TABLE "TripException" ADD COLUMN     "location" TEXT,
ADD COLUMN     "occurredAt" TIMESTAMP(3),
ADD COLUMN     "reportedById" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CARRIER';

-- CreateTable
CREATE TABLE "Consignee" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL DEFAULT 'CN-' || nextval('consignee_code_seq'),
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "mobile" TEXT,
    "altPhone" TEXT,
    "line1" TEXT,
    "line2" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT NOT NULL DEFAULT 'India',
    "postalCode" TEXT,
    "deliveryNotes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "loginEnabled" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Consignee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsigneeReceipt" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "consigneeId" TEXT NOT NULL,
    "readyAt" TIMESTAMP(3),
    "readinessNote" TEXT,
    "receivedAt" TIMESTAMP(3),
    "receivedQty" INTEGER,
    "shortageQty" INTEGER NOT NULL DEFAULT 0,
    "damagedQty" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "decision" TEXT,
    "rejectReason" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsigneeReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Consignee_code_key" ON "Consignee"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Consignee_userId_key" ON "Consignee"("userId");

-- CreateIndex
CREATE INDEX "Consignee_companyId_idx" ON "Consignee"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "ConsigneeReceipt_tripId_key" ON "ConsigneeReceipt"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_userId_key" ON "Driver"("userId");

-- CreateIndex
CREATE INDEX "Trip_consigneeId_idx" ON "Trip"("consigneeId");

-- CreateIndex
CREATE INDEX "Trip_driverId_idx" ON "Trip"("driverId");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consignee" ADD CONSTRAINT "Consignee_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsigneeReceipt" ADD CONSTRAINT "ConsigneeReceipt_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

