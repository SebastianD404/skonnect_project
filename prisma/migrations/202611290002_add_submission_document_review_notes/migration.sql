ALTER TABLE "submissions"
ADD COLUMN "coeReviewNotes" TEXT,
ADD COLUMN "gradesReviewNotes" TEXT;

UPDATE "submissions"
SET "coeReviewNotes" = "reviewNotes"
WHERE "reviewNotes" IS NOT NULL
  AND 'COE' = ANY("flaggedFields");

UPDATE "submissions"
SET "gradesReviewNotes" = "reviewNotes"
WHERE "reviewNotes" IS NOT NULL
  AND 'GRADE_REPORT' = ANY("flaggedFields");
