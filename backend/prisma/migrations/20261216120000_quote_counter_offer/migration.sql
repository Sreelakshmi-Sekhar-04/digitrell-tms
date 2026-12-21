-- Counter offers from non-contract carriers on a broadcast request.
ALTER TABLE "Quote" ADD COLUMN "counterFreight" DECIMAL(12,2),
ADD COLUMN "additionalCharges" DECIMAL(12,2),
ADD COLUMN "counterReason" TEXT;
