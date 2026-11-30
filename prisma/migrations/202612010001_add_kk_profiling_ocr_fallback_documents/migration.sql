ALTER TABLE "kk_profiling_registrations"
ADD COLUMN "ocr_fallback_documents" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
