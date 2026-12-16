-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "carrierReasonId" TEXT,
ADD COLUMN     "shipperReasonId" TEXT;

-- CreateTable
CREATE TABLE "TripReason" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "note" VARCHAR(280),
    "eta" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripReason_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TripReason_tripId_side_createdAt_idx" ON "TripReason"("tripId", "side", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "TripReason" ADD CONSTRAINT "TripReason_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
