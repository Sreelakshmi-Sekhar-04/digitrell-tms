-- Driver app extension: per-trip allowance, driver-added expenses with approval, leave requests.
-- Add-only. Existing expenses and leave were entered by the carrier, so they stay APPROVED.

-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "tripAllowance" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "DriverSettlement" ADD COLUMN     "allowance" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "allowanceFixedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "DriverLeave" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "requestedBy" TEXT NOT NULL DEFAULT 'CARRIER',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'APPROVED';

-- AlterTable: DriverExpense (carrierId and driverId are filled from the settlement, then made required)
ALTER TABLE "DriverExpense" ADD COLUMN     "carrierId" TEXT,
ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "driverId" TEXT,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CARRIER',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "DriverExpense" e SET "carrierId" = s."carrierId", "driverId" = s."driverId"
FROM "DriverSettlement" s WHERE s."id" = e."settlementId";

ALTER TABLE "DriverExpense" ALTER COLUMN "carrierId" SET NOT NULL, ALTER COLUMN "driverId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "DriverExpense_driverId_status_idx" ON "DriverExpense"("driverId", "status");

-- CreateIndex
CREATE INDEX "DriverExpense_carrierId_status_idx" ON "DriverExpense"("carrierId", "status");

-- CreateIndex
CREATE INDEX "DriverLeave_carrierId_status_idx" ON "DriverLeave"("carrierId", "status");

-- CreateIndex
CREATE INDEX "DriverSettlement_driverId_status_idx" ON "DriverSettlement"("driverId", "status");

-- AddForeignKey
ALTER TABLE "DriverExpense" ADD CONSTRAINT "DriverExpense_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverExpense" ADD CONSTRAINT "DriverExpense_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
