-- Repair schema drift that stopped the catalog expand migration in production.
--
-- 20260218225434_remove_legacy_user_table recreates "Movie"."status" and
-- "VideoGame"."status" as "ItemStatus". In production that migration is
-- recorded as applied, but those columns were left as text, so the expand
-- migration's UNION of the three kinds' statuses failed (42804: UNION types
-- "ItemStatus" and text cannot be matched).
--
-- This runs before 20261212140000_catalog_expand and converts any such column.
-- Where the column is already "ItemStatus" (every database built from the
-- migrations) it does nothing. A value that isn't an "ItemStatus" fails the
-- cast and rolls the whole migration back, rather than being guessed at.

DO $$
DECLARE
    target text;
BEGIN
    FOREACH target IN ARRAY ARRAY['Movie', 'VideoGame'] LOOP
        IF EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = current_schema()
              AND table_name = target
              AND column_name = 'status'
              AND udt_name <> 'ItemStatus'
        ) THEN
            RAISE NOTICE 'repair_status_drift: converting %.status to "ItemStatus"', target;
            -- A text default can't be cast in place; set it again after.
            EXECUTE format('ALTER TABLE %I ALTER COLUMN "status" DROP DEFAULT', target);
            EXECUTE format(
                'ALTER TABLE %I ALTER COLUMN "status" TYPE "ItemStatus" USING "status"::text::"ItemStatus"',
                target
            );
            EXECUTE format(
                'ALTER TABLE %I ALTER COLUMN "status" SET DEFAULT ''NOT_STARTED''::"ItemStatus"',
                target
            );
            EXECUTE format('ALTER TABLE %I ALTER COLUMN "status" SET NOT NULL', target);
        END IF;
    END LOOP;
END $$;
