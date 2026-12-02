-- Shipper additions (additive only).
ALTER TABLE "Trip" ADD COLUMN "reportingAt" TIMESTAMP(3), ADD COLUMN "deliveryOrderNo" TEXT;
ALTER TABLE "RateCardLine" ADD COLUMN "freeHours" INTEGER;
ALTER TABLE "ShipperPolicy"
  ADD COLUMN "freeWaitingHours" INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN "hardCopyPodForPayment" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "paymentTermsDays" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "ShipperCarrier"
  ADD COLUMN "freightPoNumber" TEXT,
  ADD COLUMN "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN "internalNote" TEXT;
