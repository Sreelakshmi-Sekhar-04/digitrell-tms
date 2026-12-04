-- Driver advances and settlement (carrier only). Additive.
-- AlterTable
ALTER TABLE "CarrierPolicy" ADD COLUMN "maxAdvancePct" DECIMAL(5,2) NOT NULL DEFAULT 60,
ADD COLUMN "advanceApprovalAbove" DECIMAL(12,2) NOT NULL DEFAULT 15000;

-- CreateTable
CREATE TABLE "DriverAdvance" (
    "id" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ADVANCE',
    "reversesId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "purpose" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "upiIdUsed" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL,
    "approvalId" TEXT,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "paidAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "rejectReason" TEXT,
    "settlementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverSettlement" (
    "id" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "advanceTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "expenseTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "direction" TEXT NOT NULL DEFAULT 'NIL',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "balanceMode" TEXT,
    "balanceRef" TEXT,
    "settledById" TEXT,
    "settledAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverExpense" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "receiptFileId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverExpense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverAdvance_reversesId_key" ON "DriverAdvance"("reversesId");
CREATE INDEX "DriverAdvance_tripId_idx" ON "DriverAdvance"("tripId");
CREATE INDEX "DriverAdvance_carrierId_status_idx" ON "DriverAdvance"("carrierId", "status");
CREATE INDEX "DriverAdvance_driverId_idx" ON "DriverAdvance"("driverId");
CREATE UNIQUE INDEX "DriverSettlement_tripId_driverId_key" ON "DriverSettlement"("tripId", "driverId");
CREATE INDEX "DriverExpense_settlementId_idx" ON "DriverExpense"("settlementId");

-- AddForeignKey
ALTER TABLE "DriverAdvance" ADD CONSTRAINT "DriverAdvance_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DriverAdvance" ADD CONSTRAINT "DriverAdvance_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DriverAdvance" ADD CONSTRAINT "DriverAdvance_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "DriverSettlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DriverSettlement" ADD CONSTRAINT "DriverSettlement_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DriverSettlement" ADD CONSTRAINT "DriverSettlement_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DriverExpense" ADD CONSTRAINT "DriverExpense_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "DriverSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
