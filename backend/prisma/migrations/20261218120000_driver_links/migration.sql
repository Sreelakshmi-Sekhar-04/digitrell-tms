-- Driver chat links: one trip, one driver, a hashed token. Additive.
-- CreateTable
CREATE TABLE "DriverLink" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "DriverLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverLink_tokenHash_key" ON "DriverLink"("tokenHash");

-- CreateIndex
CREATE INDEX "DriverLink_tripId_idx" ON "DriverLink"("tripId");

-- AddForeignKey
ALTER TABLE "DriverLink" ADD CONSTRAINT "DriverLink_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverLink" ADD CONSTRAINT "DriverLink_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
