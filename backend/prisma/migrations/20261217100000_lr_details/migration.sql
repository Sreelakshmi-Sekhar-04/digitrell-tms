-- LR details: invoice and weight per cargo line, consignment terms on the trip, LR issue fields,
-- lane distance, the carrier's terms of carriage and the shipper's LR defaults.
ALTER TABLE "TripMaterial" ADD COLUMN "weightKg" DECIMAL(12,2),
  ADD COLUMN "invoiceNo" TEXT,
  ADD COLUMN "invoiceDate" DATE,
  ADD COLUMN "invoiceValue" DECIMAL(14,2);

ALTER TABLE "Trip" ADD COLUMN "deliveryType" TEXT,
  ADD COLUMN "freightTerms" TEXT,
  ADD COLUMN "riskType" TEXT,
  ADD COLUMN "insuranceNote" TEXT,
  ADD COLUMN "chargedWeightKg" DECIMAL(12,2),
  ADD COLUMN "lrBranch" TEXT,
  ADD COLUMN "lrRemarks" TEXT;

ALTER TABLE "Lane" ADD COLUMN "distanceKm" INTEGER;

ALTER TABLE "LrSeries" ADD COLUMN "terms" TEXT;

ALTER TABLE "ShipperPolicy" ADD COLUMN "freightTerms" TEXT NOT NULL DEFAULT 'TO_BE_BILLED',
  ADD COLUMN "riskType" TEXT NOT NULL DEFAULT 'OWNER',
  ADD COLUMN "insuranceNote" TEXT;
