-- Delivery workflow: hashed delivery code with expiry, consignee confirmation link, missing quantity,
-- consignee remarks and return to consignor after a refused delivery.
ALTER TABLE "Trip" RENAME COLUMN "deliveryOtp" TO "deliveryOtpHash";
UPDATE "Trip" SET "deliveryOtpHash" = NULL; -- codes issued before hashing are void; a new one can be sent
ALTER TABLE "Trip" ADD COLUMN "deliveryOtpExpiresAt" TIMESTAMP(3),
  ADD COLUMN "deliveryLinkHash" TEXT,
  ADD COLUMN "deliveryLinkExpiresAt" TIMESTAMP(3),
  ADD COLUMN "deliveryDevSms" TEXT,
  ADD COLUMN "shortQty" INTEGER,
  ADD COLUMN "consigneeRemarks" TEXT,
  ADD COLUMN "returnToConsignor" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "Trip_deliveryLinkHash_key" ON "Trip"("deliveryLinkHash");
