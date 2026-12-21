-- Delivery code (OTP) sent to the consignee at Reached drop; the driver enters it to mark delivered.
ALTER TABLE "Trip" ADD COLUMN "deliveryOtp" TEXT,
  ADD COLUMN "deliveryOtpSentAt" TIMESTAMP(3),
  ADD COLUMN "deliveryOtpTries" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryCheckedAt" TIMESTAMP(3),
  ADD COLUMN "deliveryCheckedBy" TEXT,
  ADD COLUMN "deliveryCheckNote" TEXT;
