BEGIN;

CREATE TABLE "user_storage_cleanup_queue" (
    "id" TEXT NOT NULL,
    "auth_user_id" TEXT NOT NULL,
    "objects" JSONB NOT NULL DEFAULT '[]',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMP(3),
    "processed_at" TIMESTAMP(3),
    CONSTRAINT "user_storage_cleanup_queue_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "user_storage_cleanup_queue_processed_at_created_at_idx"
    ON "user_storage_cleanup_queue"("processed_at", "created_at");

DELETE FROM "notification_logs" AS log
WHERE NOT EXISTS (
    SELECT 1 FROM "users" AS account WHERE account."id" = log."userId"
);

DELETE FROM "chat_logs" AS log
WHERE log."userId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "users" AS account WHERE account."id" = log."userId"
  );

ALTER TABLE "accounting_payouts"
    DROP CONSTRAINT "accounting_payouts_granteeId_fkey";
ALTER TABLE "accounting_payouts"
    ADD CONSTRAINT "accounting_payouts_granteeId_fkey"
    FOREIGN KEY ("granteeId") REFERENCES "grantees"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "announcements"
    DROP CONSTRAINT "announcements_authorId_fkey";
ALTER TABLE "announcements"
    ADD CONSTRAINT "announcements_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "audit_logs"
    DROP CONSTRAINT "audit_logs_actorId_fkey";
ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "backup_logs"
    DROP CONSTRAINT "backup_logs_createdById_fkey";
ALTER TABLE "backup_logs"
    ADD CONSTRAINT "backup_logs_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "grantee_messages"
    DROP CONSTRAINT "grantee_messages_senderId_fkey";
ALTER TABLE "grantee_messages"
    ADD CONSTRAINT "grantee_messages_senderId_fkey"
    FOREIGN KEY ("senderId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "notification_logs"
    ADD CONSTRAINT "notification_logs_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "chat_logs"
    ADD CONSTRAINT "chat_logs_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION public.handle_auth_user_deleted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    matched_user_ids TEXT[];
    storage_objects JSONB;
BEGIN
    SELECT array_agg(account."id")
    INTO matched_user_ids
    FROM public."users" AS account
    WHERE account."id" = OLD.id::text
       OR account."authId" = OLD.id::text
       OR (
           OLD.email IS NOT NULL
           AND lower(account."email") = lower(OLD.email)
       );

    IF matched_user_ids IS NULL THEN
        RETURN OLD;
    END IF;

    WITH storage_references(bucket, reference) AS (
        SELECT 'avatars', account."avatarUrl"
        FROM public."users" AS account
        WHERE account."id" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'skeap-applications', application."enrollmentFileUrl"
        FROM public."skeap_applications" AS application
        WHERE application."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'skeap-applications', application."reportCardFileUrl"
        FROM public."skeap_applications" AS application
        WHERE application."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', application."photoFileUrl"
        FROM public."skeap_applications" AS application
        WHERE application."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', upload.value ->> 'url'
        FROM public."skeap_applications" AS application
        CROSS JOIN LATERAL jsonb_each(
            CASE
                WHEN jsonb_typeof(application."uploadedFiles") = 'object'
                    THEN application."uploadedFiles"
                ELSE '{}'::jsonb
            END
        ) AS upload(key, value)
        WHERE application."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', upload.value ->> 'url'
        FROM public."skeap_applications" AS application
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE
                WHEN jsonb_typeof(application."uploadedFiles") = 'array'
                    THEN application."uploadedFiles"
                ELSE '[]'::jsonb
            END
        ) AS upload(value)
        WHERE application."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', registration."idFrontFileUrl"
        FROM public."kk_profiling_registrations" AS registration
        WHERE registration."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', registration."idBackFileUrl"
        FROM public."kk_profiling_registrations" AS registration
        WHERE registration."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', registration."idSingleFileUrl"
        FROM public."kk_profiling_registrations" AS registration
        WHERE registration."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', registration."birthCertificateFileUrl"
        FROM public."kk_profiling_registrations" AS registration
        WHERE registration."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', registration."photoFileUrl"
        FROM public."kk_profiling_registrations" AS registration
        WHERE registration."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'revocation-proofs', grantee."revocation_proof_path"
        FROM public."grantees" AS grantee
        WHERE grantee."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'private-documents', grantee."exitClearanceUrl"
        FROM public."grantees" AS grantee
        WHERE grantee."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'grantee-submissions', submission."gradeFileUrl"
        FROM public."submissions" AS submission
        JOIN public."grantees" AS grantee ON grantee."id" = submission."granteeId"
        WHERE grantee."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'grantee-submissions', submission."coeFileUrl"
        FROM public."submissions" AS submission
        JOIN public."grantees" AS grantee ON grantee."id" = submission."granteeId"
        WHERE grantee."userId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'public image', announcement."imageUrl"
        FROM public."announcements" AS announcement
        WHERE announcement."authorId" = ANY(matched_user_ids)

        UNION ALL
        SELECT 'system-backups', backup."storagePath"
        FROM public."backup_logs" AS backup
        WHERE backup."createdById" = ANY(matched_user_ids)
    )
    SELECT coalesce(
        jsonb_agg(DISTINCT jsonb_build_object(
            'bucket', bucket,
            'reference', btrim(reference)
        )),
        '[]'::jsonb
    )
    INTO storage_objects
    FROM storage_references
    WHERE reference IS NOT NULL AND btrim(reference) <> '';

    IF jsonb_array_length(storage_objects) > 0 THEN
        INSERT INTO public.user_storage_cleanup_queue ("id", "auth_user_id", "objects")
        VALUES (gen_random_uuid()::text, OLD.id::text, storage_objects);
    END IF;

    DELETE FROM public."users" AS account
    WHERE account."id" = ANY(matched_user_ids);

    RETURN OLD;
END;
$$;

CREATE TRIGGER on_auth_user_deleted
AFTER DELETE ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_deleted();

CREATE OR REPLACE FUNCTION public.delete_user_kk_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF OLD."kkProfileId" IS NOT NULL THEN
        DELETE FROM public."kk_profiles" WHERE "id" = OLD."kkProfileId";
    END IF;
    RETURN OLD;
END;
$$;

CREATE TRIGGER delete_kk_profile_after_user_delete
AFTER DELETE ON public."users"
FOR EACH ROW EXECUTE FUNCTION public.delete_user_kk_profile();

COMMIT;
