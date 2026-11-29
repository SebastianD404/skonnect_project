ALTER TABLE "admin_settings"
ADD COLUMN "granteeComplianceProbationDays" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "grantees"
ADD COLUMN "complianceProbationDeadlineAt" TIMESTAMP(3);

ALTER TABLE "grantees"
ADD COLUMN "complianceProbationSemester" TEXT;
