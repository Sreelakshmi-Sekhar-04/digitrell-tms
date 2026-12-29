-- An active e-way bill number is unique per carrier, so one company cannot block another's number.
DROP INDEX IF EXISTS "EwayBill_number_active";
CREATE UNIQUE INDEX "EwayBill_number_active" ON "EwayBill"("carrierId", "number") WHERE "status" = 'ACTIVE';
