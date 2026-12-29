-- Platform admin stage 2 fixes (docs/admin).
-- 1) One company per GSTIN, enforced by the database (the app keeps an advisory lock for friendly errors).
--    Blank GSTINs become NULL first so they do not clash. Dev DB checked: no duplicates.
UPDATE "Company" SET "gstin" = NULL WHERE "gstin" IS NOT NULL AND btrim("gstin") = '';
CREATE UNIQUE INDEX "Company_gstin_key" ON "Company"("gstin");

-- 2) One-off backfill: a company whose first non-driver user already set a password is ACTIVE, not INVITED.
--    From now on the invite acceptance flips it (users/invite.service.ts).
UPDATE "Company" c SET "status" = 'ACTIVE'
WHERE c."status" = 'INVITED'
  AND EXISTS (SELECT 1 FROM "User" u WHERE u."companyId" = c."id" AND u."role" <> 'DRIVER' AND u."passwordHash" IS NOT NULL);
