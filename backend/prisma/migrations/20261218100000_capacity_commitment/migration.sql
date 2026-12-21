-- Capacity a contract carrier has agreed to supply per lane and vehicle (Master data > Capacity).
CREATE TABLE "CapacityCommitment" (
    "id" TEXT NOT NULL,
    "shipperId" TEXT NOT NULL,
    "carrierId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "truckType" TEXT NOT NULL,
    "bodyType" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'TRUCKS',
    "period" TEXT NOT NULL,
    "minQty" INTEGER NOT NULL,
    "maxQty" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,
    "allowExtra" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CapacityCommitment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CapacityCommitment_shipperId_carrierId_idx" ON "CapacityCommitment"("shipperId", "carrierId");

ALTER TABLE "CapacityCommitment" ADD CONSTRAINT "CapacityCommitment_shipperId_fkey" FOREIGN KEY ("shipperId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CapacityCommitment" ADD CONSTRAINT "CapacityCommitment_carrierId_fkey" FOREIGN KEY ("carrierId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
