-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "oversized" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "TripMaterial" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "packageQty" INTEGER NOT NULL,
    "packageUnit" TEXT NOT NULL,
    "length" DECIMAL(8,2),
    "width" DECIMAL(8,2),
    "height" DECIMAL(8,2),
    "dimUnit" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TripMaterial_tripId_position_key" ON "TripMaterial"("tripId", "position");

-- AddForeignKey
ALTER TABLE "TripMaterial" ADD CONSTRAINT "TripMaterial_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-added rules the database enforces itself.
ALTER TABLE "TripMaterial" ADD CONSTRAINT "TripMaterial_packageQty_positive" CHECK ("packageQty" > 0);
ALTER TABLE "TripMaterial" ADD CONSTRAINT "TripMaterial_dims_positive"
  CHECK (("length" IS NULL OR "length" > 0) AND ("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0));
ALTER TABLE "TripMaterial" ADD CONSTRAINT "TripMaterial_dims_all_or_none"
  CHECK (
    ("length" IS NULL AND "width" IS NULL AND "height" IS NULL AND "dimUnit" IS NULL)
    OR ("length" IS NOT NULL AND "width" IS NOT NULL AND "height" IS NOT NULL AND "dimUnit" IS NOT NULL)
  );
