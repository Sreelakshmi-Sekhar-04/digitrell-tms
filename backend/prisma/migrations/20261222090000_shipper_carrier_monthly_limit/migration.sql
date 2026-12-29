-- A shipper-set cap on shipments per calendar month for one carrier, across all routes. Null = no limit.
ALTER TABLE "ShipperCarrier" ADD COLUMN "monthlyShipmentLimit" INTEGER;
