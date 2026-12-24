-- Speed only: indexes for carrier/driver trip lists, carrier quotes, invoices by carrier and the trip timeline.
CREATE INDEX IF NOT EXISTS "Trip_carrierId_status_idx" ON "Trip"("carrierId", "status");
CREATE INDEX IF NOT EXISTS "Trip_driverId_status_idx" ON "Trip"("driverId", "status");
CREATE INDEX IF NOT EXISTS "Trip_truckId_idx" ON "Trip"("truckId");
CREATE INDEX IF NOT EXISTS "Quote_carrierId_status_idx" ON "Quote"("carrierId", "status");
CREATE INDEX IF NOT EXISTS "Invoice_carrierId_idx" ON "Invoice"("carrierId");
CREATE INDEX IF NOT EXISTS "AuditLog_tripId_idx" ON "AuditLog"("tripId");
CREATE INDEX IF NOT EXISTS "Approval_tripId_idx" ON "Approval"("tripId");
