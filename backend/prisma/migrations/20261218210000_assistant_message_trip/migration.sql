-- Which shipment an assistant message is about (add-only), so the chat can be grouped by shipment.
ALTER TABLE "AssistantMessage" ADD COLUMN "tripId" TEXT;

CREATE INDEX "AssistantMessage_conversationId_tripId_idx" ON "AssistantMessage"("conversationId", "tripId");

ALTER TABLE "AssistantMessage" ADD CONSTRAINT "AssistantMessage_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill 1: the reply that announced a confirmed action gets that action's trip.
UPDATE "AssistantMessage" m SET "tripId" = t."id"
FROM "AssistantAction" a, "Trip" t
WHERE a."messageId" = m."id" AND a."status" = 'CONFIRMED'
  AND t."id" = a."resultRef"->>'tripId' AND m."tripId" IS NULL;

-- Backfill 2: a trip number in the text, only a trip the conversation's company can see (shipper or carrier side).
UPDATE "AssistantMessage" m SET "tripId" = x."id"
FROM (
  SELECT m2."id" AS mid, t."id" AS id,
         ROW_NUMBER() OVER (PARTITION BY m2."id" ORDER BY t."createdAt" DESC) AS rn
  FROM "AssistantMessage" m2
  JOIN "AssistantConversation" c ON c."id" = m2."conversationId"
  JOIN LATERAL (SELECT (regexp_match(m2."content", '\mSH-[0-9]+'))[1] AS num) r ON r.num IS NOT NULL
  JOIN "Trip" t ON t."number" = r.num AND (t."shipperId" = c."companyId" OR t."carrierId" = c."companyId")
  WHERE m2."role" IN ('user', 'assistant') AND m2."tripId" IS NULL
) x
WHERE m."id" = x.mid AND x.rn = 1;
