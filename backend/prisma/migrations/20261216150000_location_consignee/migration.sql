-- Consignee details on saved locations (Master data > Locations), for the LR, e-way bill and delivery.
ALTER TABLE "Address" ADD COLUMN "consigneeName" TEXT,
ADD COLUMN "gstin" TEXT,
ADD COLUMN "state" TEXT,
ADD COLUMN "pincode" TEXT;
