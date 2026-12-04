-- Sourcing modes: contract-rate offers to ticked carriers, or a broadcast for quotes. Additive only.
-- CreateEnum
CREATE TYPE "SourcingMode" AS ENUM ('CONTRACT', 'BROADCAST');

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN "sourcingMode" "SourcingMode";

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN "includes" TEXT,
ADD COLUMN "truckTypeOffered" TEXT,
ADD COLUMN "canPickupAt" TIMESTAMP(3),
ADD COLUMN "validUntil" TIMESTAMP(3),
ADD COLUMN "transitDays" INTEGER,
ADD COLUMN "note" TEXT;
