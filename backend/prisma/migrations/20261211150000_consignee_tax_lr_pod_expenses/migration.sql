-- Consignee tax details, delivery locations and contacts; driver details; structured LR; POD verification;
-- driver expenses for review; fuller consignee receipt. Additive only.

CREATE SEQUENCE IF NOT EXISTS driver_code_seq START 1001;

-- AlterTable
ALTER TABLE "Address" ADD COLUMN     "area" TEXT,
ADD COLUMN     "consigneeId" TEXT,
ADD COLUMN     "district" TEXT,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "line2" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "state" TEXT;

-- AlterTable
ALTER TABLE "Consignee" ADD COLUMN     "area" TEXT,
ADD COLUMN     "businessType" TEXT,
ADD COLUMN     "cin" TEXT,
ADD COLUMN     "deliveryWindow" TEXT,
ADD COLUMN     "designation" TEXT,
ADD COLUMN     "district" TEXT,
ADD COLUMN     "gstRegType" TEXT NOT NULL DEFAULT 'REGULAR',
ADD COLUMN     "gstStateCode" TEXT,
ADD COLUMN     "gstin" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "otherRegistration" TEXT,
ADD COLUMN     "pan" TEXT,
ADD COLUMN     "paymentTerms" TEXT,
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "stateCode" TEXT,
ADD COLUMN     "tradeName" TEXT;

-- AlterTable
ALTER TABLE "DeliveryConfirmation" ADD COLUMN     "deliveryLocationId" TEXT,
ADD COLUMN     "discrepancyStatus" TEXT,
ADD COLUMN     "expectedQty" INTEGER,
ADD COLUMN     "onBehalf" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "receiverContact" TEXT,
ADD COLUMN     "receiverName" TEXT,
ADD COLUMN     "resolutionNote" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedById" TEXT,
ADD COLUMN     "unit" TEXT,
ADD COLUMN     "wrongQty" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "podStatus" TEXT,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "snapshot" JSONB,
ADD COLUMN     "uploadedById" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "address" TEXT,
ADD COLUMN     "altPhone" TEXT,
ADD COLUMN     "associationType" TEXT,
ADD COLUMN     "code" TEXT NOT NULL DEFAULT 'DR-' || nextval('driver_code_seq'),
ADD COLUMN     "countryCode" TEXT NOT NULL DEFAULT '+91',
ADD COLUMN     "licenceIssueDate" TIMESTAMP(3),
ADD COLUMN     "licenceState" TEXT;

-- AlterTable
ALTER TABLE "DriverExpense" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN     "driverId" TEXT,
ADD COLUMN     "expenseDate" TIMESTAMP(3),
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CARRIER',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'APPROVED';

-- AlterTable
ALTER TABLE "LrSeries" ADD COLUMN     "bookingBranch" TEXT,
ADD COLUMN     "defaultRisk" TEXT,
ADD COLUMN     "terms" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "consigneeContactId" TEXT;

-- CreateTable
CREATE TABLE "ConsigneeContact" (
    "id" TEXT NOT NULL,
    "consigneeId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'RECEIVING',
    "name" TEXT NOT NULL,
    "designation" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsigneeContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LrDetail" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "copyLabels" TEXT[] DEFAULT ARRAY['CONSIGNOR', 'CONSIGNEE', 'CARRIER']::TEXT[],
    "bookingBranch" TEXT,
    "deliveryBranch" TEXT,
    "distanceKm" INTEGER,
    "freightAmount" DECIMAL(12,2),
    "freightType" TEXT NOT NULL DEFAULT 'TO_BE_BILLED',
    "paymentStatus" TEXT NOT NULL DEFAULT 'UNPAID',
    "gstPayer" TEXT,
    "gstRatePct" DECIMAL(5,2),
    "gstAmount" DECIMAL(12,2),
    "freightRemarks" TEXT,
    "riskType" TEXT,
    "insurer" TEXT,
    "policyNo" TEXT,
    "insuredValue" DECIMAL(14,2),
    "specialHandling" TEXT,
    "remarks" TEXT,
    "terms" TEXT,
    "consignorAckName" TEXT,
    "consignorAckAt" TIMESTAMP(3),
    "carrierRepName" TEXT,
    "ewayValidUntil" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LrDetail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LrItem" (
    "id" TEXT NOT NULL,
    "lrDetailId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "packages" INTEGER NOT NULL,
    "packageType" TEXT NOT NULL,
    "packingType" TEXT,
    "description" TEXT NOT NULL,
    "actualWeight" DECIMAL(12,2) NOT NULL,
    "chargedWeight" DECIMAL(12,2),
    "weightUnit" TEXT NOT NULL DEFAULT 'KG',
    "invoiceNo" TEXT,
    "invoiceValue" DECIMAL(14,2),
    "remarks" TEXT,

    CONSTRAINT "LrItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsigneeContact_consigneeId_idx" ON "ConsigneeContact"("consigneeId");

-- CreateIndex
CREATE UNIQUE INDEX "LrDetail_tripId_key" ON "LrDetail"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "LrItem_lrDetailId_position_key" ON "LrItem"("lrDetailId", "position");

-- CreateIndex
CREATE INDEX "Address_consigneeId_idx" ON "Address"("consigneeId");

-- CreateIndex
CREATE INDEX "Consignee_shipperId_gstin_idx" ON "Consignee"("shipperId", "gstin");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_code_key" ON "Driver"("code");

-- CreateIndex
CREATE INDEX "DriverExpense_tripId_idx" ON "DriverExpense"("tripId");

-- AddForeignKey
ALTER TABLE "Address" ADD CONSTRAINT "Address_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_consigneeContactId_fkey" FOREIGN KEY ("consigneeContactId") REFERENCES "ConsigneeContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsigneeContact" ADD CONSTRAINT "ConsigneeContact_consigneeId_fkey" FOREIGN KEY ("consigneeId") REFERENCES "Consignee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LrDetail" ADD CONSTRAINT "LrDetail_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LrItem" ADD CONSTRAINT "LrItem_lrDetailId_fkey" FOREIGN KEY ("lrDetailId") REFERENCES "LrDetail"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: existing PODs keep their state (accepted = APPROVED, otherwise waiting for a person).
UPDATE "Document" d SET "podStatus" = CASE WHEN t."podAcceptedAt" IS NOT NULL THEN 'APPROVED' ELSE 'PENDING_VERIFICATION' END,
  "verifiedAt" = t."podAcceptedAt", "verifiedById" = t."podAcceptedById"
FROM "Trip" t WHERE d."tripId" = t."id" AND d."kind" = 'POD';

-- Backfill: a consignee's default drop address becomes its delivery location when no other consignee uses it.
UPDATE "Address" a SET "consigneeId" = c."id"
FROM "Consignee" c
WHERE c."defaultAddressId" = a."id"
  AND (SELECT count(*) FROM "Consignee" c2 WHERE c2."defaultAddressId" = a."id") = 1;

-- Backfill: expenses know their driver.
UPDATE "DriverExpense" e SET "driverId" = s."driverId" FROM "DriverSettlement" s WHERE e."settlementId" = s."id";
