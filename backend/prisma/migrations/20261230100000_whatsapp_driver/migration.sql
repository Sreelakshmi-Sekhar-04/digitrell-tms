-- CreateTable
CREATE TABLE "WhatsAppEvent" (
    "id" TEXT NOT NULL,
    "waEventKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "driverId" TEXT,
    "carrierId" TEXT,
    "tripId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "outcome" TEXT,
    "phoneMasked" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppOutbox" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "driverId" TEXT,
    "tripId" TEXT,
    "dedupeKey" TEXT,
    "template" TEXT,
    "watiMessageId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'QUEUED',
    "error" TEXT,
    "phoneMasked" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppSession" (
    "driverId" TEXT NOT NULL,
    "lastInboundAt" TIMESTAMP(3),
    "activeTripId" TEXT,
    "pending" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppSession_pkey" PRIMARY KEY ("driverId")
);

-- CreateTable
CREATE TABLE "WhatsAppUnknownReply" (
    "phoneHash" TEXT NOT NULL,
    "repliedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppUnknownReply_pkey" PRIMARY KEY ("phoneHash")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppEvent_waEventKey_key" ON "WhatsAppEvent"("waEventKey");

-- CreateIndex
CREATE INDEX "WhatsAppEvent_driverId_createdAt_idx" ON "WhatsAppEvent"("driverId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppEvent_tripId_idx" ON "WhatsAppEvent"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppOutbox_dedupeKey_key" ON "WhatsAppOutbox"("dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppOutbox_watiMessageId_key" ON "WhatsAppOutbox"("watiMessageId");

-- CreateIndex
CREATE INDEX "WhatsAppOutbox_driverId_tripId_idx" ON "WhatsAppOutbox"("driverId", "tripId");

