-- CreateTable
CREATE TABLE "InsightRecord" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "entityKey" TEXT NOT NULL DEFAULT 'all',
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "positive" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "recurrences" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "content" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "aiWritten" BOOLEAN NOT NULL DEFAULT false,
    "firstDetectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastDetectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsightRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InsightRecord_companyId_side_code_entityKey_key" ON "InsightRecord"("companyId", "side", "code", "entityKey");

-- CreateIndex
CREATE INDEX "InsightRecord_companyId_side_status_idx" ON "InsightRecord"("companyId", "side", "status");
