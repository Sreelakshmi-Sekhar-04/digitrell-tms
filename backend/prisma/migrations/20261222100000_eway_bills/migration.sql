-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "transporterId" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "ewbOverrideAt" TIMESTAMP(3),
ADD COLUMN     "ewbOverrideById" TEXT,
ADD COLUMN     "ewbOverrideReason" TEXT;

-- AlterTable
ALTER TABLE "TripMaterial" ADD COLUMN     "cessAmount" DECIMAL(14,2),
ADD COLUMN     "cessRate" DECIMAL(5,2),
ADD COLUMN     "cgstAmount" DECIMAL(14,2),
ADD COLUMN     "cgstRate" DECIMAL(5,2),
ADD COLUMN     "hsnCode" TEXT,
ADD COLUMN     "igstAmount" DECIMAL(14,2),
ADD COLUMN     "igstRate" DECIMAL(5,2),
ADD COLUMN     "invoiceId" TEXT,
ADD COLUMN     "quantity" DECIMAL(14,3),
ADD COLUMN     "sgstAmount" DECIMAL(14,2),
ADD COLUMN     "sgstRate" DECIMAL(5,2),
ADD COLUMN     "taxableValue" DECIMAL(14,2),
ADD COLUMN     "uqc" TEXT;

-- CreateTable
CREATE TABLE "GoodsInvoice" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "numberKey" TEXT NOT NULL,
    "date" DATE,
    "value" DECIMAL(14,2),
    "otherValue" DECIMAL(14,2),
    "docType" TEXT,
    "supplyType" TEXT NOT NULL DEFAULT 'O',
    "subSupplyType" TEXT,
    "transactionType" TEXT,
    "fromGstin" TEXT,
    "toGstin" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoodsInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EwayBill" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "number" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "source" TEXT NOT NULL,
    "provider" TEXT,
    "generatedAt" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "distanceKm" INTEGER,
    "vehicleType" TEXT NOT NULL DEFAULT 'R',
    "vehicleNo" TEXT,
    "transporterId" TEXT,
    "extendCount" INTEGER NOT NULL DEFAULT 0,
    "generatedById" TEXT,
    "cancelReasonCode" TEXT,
    "cancelRemark" TEXT,
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "consolidatedId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EwayBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EwayBillVehicle" (
    "id" TEXT NOT NULL,
    "ewayBillId" TEXT NOT NULL,
    "vehicleNo" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "remark" TEXT,
    "fromPlace" TEXT,
    "fromStateCode" TEXT,
    "validUntil" TIMESTAMP(3),
    "changedById" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EwayBillVehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsolidatedEwayBill" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "vehicleNo" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "generatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsolidatedEwayBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EwbApiLog" (
    "id" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "tripId" TEXT,
    "ewayBillId" TEXT,
    "operation" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "request" JSONB NOT NULL,
    "response" JSONB,
    "ok" BOOLEAN NOT NULL,
    "errorCode" TEXT,
    "httpStatus" INTEGER,
    "durationMs" INTEGER NOT NULL,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EwbApiLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EwbStateLimit" (
    "stateCode" TEXT NOT NULL,
    "stateName" TEXT NOT NULL,
    "intrastateLimit" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EwbStateLimit_pkey" PRIMARY KEY ("stateCode")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoodsInvoice_tripId_numberKey_key" ON "GoodsInvoice"("tripId", "numberKey");

-- CreateIndex
CREATE INDEX "EwayBill_tripId_idx" ON "EwayBill"("tripId");

-- CreateIndex
CREATE INDEX "EwayBill_number_idx" ON "EwayBill"("number");

-- CreateIndex
CREATE INDEX "EwayBill_status_validUntil_idx" ON "EwayBill"("status", "validUntil");

-- CreateIndex
CREATE INDEX "EwayBillVehicle_ewayBillId_idx" ON "EwayBillVehicle"("ewayBillId");

-- CreateIndex
CREATE INDEX "ConsolidatedEwayBill_tripId_idx" ON "ConsolidatedEwayBill"("tripId");

-- CreateIndex
CREATE INDEX "EwbApiLog_carrierId_createdAt_idx" ON "EwbApiLog"("carrierId", "createdAt");

-- CreateIndex
CREATE INDEX "EwbApiLog_tripId_idx" ON "EwbApiLog"("tripId");

-- CreateIndex
CREATE INDEX "TripMaterial_invoiceId_idx" ON "TripMaterial"("invoiceId");

-- AddForeignKey
ALTER TABLE "TripMaterial" ADD CONSTRAINT "TripMaterial_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "GoodsInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsInvoice" ADD CONSTRAINT "GoodsInvoice_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EwayBill" ADD CONSTRAINT "EwayBill_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EwayBill" ADD CONSTRAINT "EwayBill_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "GoodsInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EwayBill" ADD CONSTRAINT "EwayBill_consolidatedId_fkey" FOREIGN KEY ("consolidatedId") REFERENCES "ConsolidatedEwayBill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EwayBillVehicle" ADD CONSTRAINT "EwayBillVehicle_ewayBillId_fkey" FOREIGN KEY ("ewayBillId") REFERENCES "EwayBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsolidatedEwayBill" ADD CONSTRAINT "ConsolidatedEwayBill_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial unique indexes (Prisma 5 cannot express them). Future `migrate dev` output will try to DROP these: delete those lines.
CREATE UNIQUE INDEX "EwayBill_one_live_per_invoice" ON "EwayBill"("invoiceId")
  WHERE "status" IN ('PENDING','ACTIVE') AND "invoiceId" IS NOT NULL;
CREATE UNIQUE INDEX "EwayBill_number_active" ON "EwayBill"("number") WHERE "status" = 'ACTIVE';

-- Data migration 1: GoodsInvoice from TripMaterial, grouped by trip and lower(trim(invoiceNo)).
-- Date and value come from the line with the lowest position (every line repeats the whole invoice value today).
INSERT INTO "GoodsInvoice" ("id", "tripId", "number", "numberKey", "date", "value", "updatedAt")
SELECT DISTINCT ON (m."tripId", lower(trim(m."invoiceNo")))
  gen_random_uuid()::text, m."tripId", trim(m."invoiceNo"), lower(trim(m."invoiceNo")),
  m."invoiceDate", m."invoiceValue", CURRENT_TIMESTAMP
FROM "TripMaterial" m
WHERE m."invoiceNo" IS NOT NULL AND trim(m."invoiceNo") <> ''
ORDER BY m."tripId", lower(trim(m."invoiceNo")), m."position";

UPDATE "TripMaterial" m SET "invoiceId" = g."id"
FROM "GoodsInvoice" g
WHERE g."tripId" = m."tripId" AND g."numberKey" = lower(trim(m."invoiceNo"));

-- Data migration 2: EwayBill rows from Document kind EWAY_BILL on trips that have a carrier.
-- Older duplicates of a live number are voided first so the partial unique index holds.
INSERT INTO "EwayBill" ("id", "tripId", "carrierId", "invoiceId", "number", "status", "source", "generatedAt",
  "generatedById", "validUntil", "vehicleNo", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, d."tripId", t."carrierId",
  CASE WHEN (SELECT count(*) FROM "GoodsInvoice" g WHERE g."tripId" = d."tripId") = 1
       THEN (SELECT g."id" FROM "GoodsInvoice" g WHERE g."tripId" = d."tripId") END,
  d."number",
  CASE
    WHEN d."isVoid" THEN 'VOID'
    WHEN d."validUntil" IS NOT NULL AND d."validUntil" < now() - interval '8 hours' THEN 'EXPIRED'
    WHEN d."number" IS NOT NULL AND d."rn" > 1 THEN 'VOID'
    ELSE 'ACTIVE'
  END,
  'MANUAL', d."createdAt", d."issuedById", d."validUntil",
  NULLIF(replace(COALESCE(t."truckNumber", ''), ' ', ''), ''), d."createdAt", CURRENT_TIMESTAMP
FROM (
  SELECT doc.*, row_number() OVER (
    PARTITION BY doc."number"
    ORDER BY doc."createdAt" DESC, doc."id"
  ) AS rn
  FROM "Document" doc
  WHERE doc."kind" = 'EWAY_BILL'
    AND NOT doc."isVoid"
    AND NOT (doc."validUntil" IS NOT NULL AND doc."validUntil" < now() - interval '8 hours')
  UNION ALL
  SELECT doc.*, 1 AS rn FROM "Document" doc
  WHERE doc."kind" = 'EWAY_BILL'
    AND (doc."isVoid" OR (doc."validUntil" IS NOT NULL AND doc."validUntil" < now() - interval '8 hours'))
) d
JOIN "Trip" t ON t."id" = d."tripId" AND t."carrierId" IS NOT NULL;
