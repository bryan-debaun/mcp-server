# Catalog expand: checking and rolling back (#232)

`20261212140000_catalog_expand` adds ADR 0011's normalised catalog next to the old per-kind tables. It changes nothing that was already there, apart from two new columns on `Book`, `Movie` and `VideoGame`. While it is live, the server writes both shapes and reads the new one. The contract migration (#233) drops the old shape later.

## Before deploying: out-of-range ratings

The migration refuses to run if any rating is outside 1 to 10, naming each row. It doesn't clamp them, because the right value is a judgement only you can make. To check production first, run this against it, read-only:

```sql
SELECT 'Book' AS t, id, rating FROM "Book" WHERE rating NOT BETWEEN 1 AND 10
UNION ALL SELECT 'Movie', id, rating FROM "Movie" WHERE rating NOT BETWEEN 1 AND 10
UNION ALL SELECT 'VideoGame', id, rating FROM "VideoGame" WHERE rating NOT BETWEEN 1 AND 10;
```

No rows means the migration's guard will pass. Fix any rows it returns by hand before you deploy.

## If the migration fails on deploy

**Don't assume a failure changed nothing.** Prisma doesn't run a migration as one transaction: the statements before the failing one stay applied (seen on 2026-12-15 with `20261220120000_drop_legacy_catalog`, see [catalog-contract.md](catalog-contract.md)). Check what is there before retrying, and write a retried migration so it can run again from wherever the failure left it (`IF EXISTS`, `IF NOT EXISTS`). The container exits rather than start against a half-migrated database (`scripts/docker-entrypoint.sh`), and Render keeps the previous deploy running.

Prisma records the attempt as failed, and refuses later deploys until you clear it:

1. Read the error in the Render deploy log. The migration's own checks start with `catalog_expand:` and say what was wrong.
2. Fix the cause, for example a rating out of range.
3. Mark the attempt rolled back, over the direct (session) connection:

   ```sh
   # Bash, with the secret already exported
   DATABASE_URL="$DATABASE_URL_DIRECT" pnpm exec prisma migrate resolve --rolled-back 20261212140000_catalog_expand
   ```

   ```powershell
   # PowerShell, through Doppler (single quotes, so the inner shell expands $env:)
   doppler run --config prd -- powershell -NoProfile -Command '$env:DATABASE_URL = $env:DATABASE_URL_DIRECT; pnpm exec prisma migrate resolve --rolled-back 20261212140000_catalog_expand'
   ```

   Don't rely on `prisma migrate status` to confirm the failure first: on 2026-12-12 it listed only the next untried migration and didn't mention the failed one. Read `_prisma_migrations` instead. A failed attempt has `finished_at` and `rolled_back_at` both null and `applied_steps_count` 0.

4. Redeploy.

Deploying a fix without step 3 doesn't help: `migrate deploy` stops at the failed record (P3009) before it reaches any new migration.

### What happened on 2026-12-12

The first production deploy failed with `42804: UNION types "ItemStatus" and text cannot be matched`. In production, `Movie.status` and `VideoGame.status` were still `text`. `20260218225434_remove_legacy_user_table` should have made them `ItemStatus`, and it is recorded as applied, but those columns never changed. `20261212130000_repair_status_drift` now converts them before the expand migration runs, and does nothing on a database built from the migrations.

Production may have drifted in other places that migration was meant to change. Running `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma` against production would list them.

## Rolling back after it has applied

You only need this if the new shape has to go. For example, if the backfill turned out wrong and you want to start again.

**Not after #233 step 3.** From step 3 the old columns and the `Author`/`BookAuthor` tables stop receiving writes, and new books, movies and games leave them empty, so the old code would read a stale or broken catalog. Once step 3 has deployed, don't roll back this way: restore from the snapshot taken before it ([catalog-contract.md](catalog-contract.md)).

**Before step 3, nothing is lost.** Every write also goes to the old tables, and the old tables are complete. The steps below remove only what the migration added.

1. **Redeploy the commit before #232 first.** The current code reads the new tables, so it fails once they are gone. The old code doesn't know they exist.
2. **Run this as the migration owner**, over the direct connection:

   ```sql
   BEGIN;
   DROP TABLE "Review", "Contribution", "CreatorRole", "Creator",
              "LibraryEntry", "VideoGamePlatform";
   -- Each drop takes that table's key into "Work", its CHECK and its index.
   ALTER TABLE "Book"      DROP COLUMN "workId", DROP COLUMN "kind";
   ALTER TABLE "Movie"     DROP COLUMN "workId", DROP COLUMN "kind";
   ALTER TABLE "VideoGame" DROP COLUMN "workId", DROP COLUMN "kind";
   DROP TABLE "Work";
   DROP TYPE "WorkKind", "CreatorRoleType";
   DELETE FROM "_prisma_migrations"
    WHERE migration_name = '20261212140000_catalog_expand';
   COMMIT;
   ```

3. **To apply it again later,** deploy #232 again. The migration runs from scratch and backfills from the old tables, which now hold every write made in between.

The rollback was rehearsed against a copy of a migrated database. Afterwards `prisma migrate status` listed the migration as not yet applied, and applying it again produced the same rows.
