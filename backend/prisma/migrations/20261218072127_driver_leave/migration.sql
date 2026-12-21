-- AlterTable
ALTER TABLE "Claim" ALTER COLUMN "number" SET DEFAULT 'CL-' || nextval('claim_number_seq');

-- AlterTable
ALTER TABLE "Trip" ALTER COLUMN "number" SET DEFAULT 'SH-' || nextval('trip_number_seq');

-- CreateTable
CREATE TABLE "DriverLeave" (
    "id" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "DriverLeave_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DriverLeave_carrierId_driverId_fromDate_idx" ON "DriverLeave"("carrierId", "driverId", "fromDate");

-- AddForeignKey
ALTER TABLE "DriverLeave" ADD CONSTRAINT "DriverLeave_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
