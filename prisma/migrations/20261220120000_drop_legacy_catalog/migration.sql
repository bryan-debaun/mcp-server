-- #233, the last step of ADR 0011's contract: drop the catalog's old shape.
--
-- Nothing has read or written any of this since #233 step 3 (books, movies,
-- games, authors) and step 4 (content creators, client 2.0), and step 3
-- relaxed the columns' NOT NULLs. The revision still serving while this runs
-- is step 4's, which knows none of it, so the drop is safe mid-deploy.
--
-- Before each step deployed, docs/runbooks/catalog-contract.md's read-only
-- queries confirmed production's new shape held everything the old one did.
-- This can't be undone from the old tables: restore from the snapshot taken
-- before it if it must be.
--
-- Generated with `prisma migrate diff` from a migrated database to
-- schema.prisma, so it drops exactly what the schema no longer maps.
--
-- Every drop is IF EXISTS. Production never had `Book_status_idx` (it had
-- drifted from the migrations), and the first attempt on 2026-12-15 failed
-- there. Prisma doesn't run a migration as one transaction, so the
-- statements before the failure stayed applied (both BookAuthor foreign
-- keys and `Book_rating_idx`). The re-run after `migrate resolve
-- --rolled-back` must get past whatever is already gone.

-- DropForeignKey
ALTER TABLE "BookAuthor" DROP CONSTRAINT IF EXISTS "BookAuthor_authorId_fkey";

-- DropForeignKey
ALTER TABLE "BookAuthor" DROP CONSTRAINT IF EXISTS "BookAuthor_bookId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "Book_rating_idx";

-- DropIndex
DROP INDEX IF EXISTS "Book_status_idx";

-- DropIndex
DROP INDEX IF EXISTS "Book_title_idx";

-- DropIndex
DROP INDEX IF EXISTS "Creator_legacyContentCreatorId_key";

-- DropIndex
DROP INDEX IF EXISTS "Movie_rating_idx";

-- DropIndex
DROP INDEX IF EXISTS "Movie_title_idx";

-- DropIndex
DROP INDEX IF EXISTS "VideoGame_platform_idx";

-- DropIndex
DROP INDEX IF EXISTS "VideoGame_rating_idx";

-- DropIndex
DROP INDEX IF EXISTS "VideoGame_title_idx";

-- AlterTable
ALTER TABLE "Book" DROP COLUMN IF EXISTS "createdAt",
DROP COLUMN IF EXISTS "description",
DROP COLUMN IF EXISTS "publishedAt",
DROP COLUMN IF EXISTS "ratedAt",
DROP COLUMN IF EXISTS "rating",
DROP COLUMN IF EXISTS "review",
DROP COLUMN IF EXISTS "status",
DROP COLUMN IF EXISTS "title",
DROP COLUMN IF EXISTS "updatedAt";

-- AlterTable
ALTER TABLE "Creator" DROP COLUMN IF EXISTS "legacyContentCreatorId";

-- AlterTable
ALTER TABLE "Movie" DROP COLUMN IF EXISTS "createdAt",
DROP COLUMN IF EXISTS "description",
DROP COLUMN IF EXISTS "ratedAt",
DROP COLUMN IF EXISTS "rating",
DROP COLUMN IF EXISTS "releasedAt",
DROP COLUMN IF EXISTS "review",
DROP COLUMN IF EXISTS "status",
DROP COLUMN IF EXISTS "title",
DROP COLUMN IF EXISTS "updatedAt";

-- AlterTable
ALTER TABLE "VideoGame" DROP COLUMN IF EXISTS "createdAt",
DROP COLUMN IF EXISTS "description",
DROP COLUMN IF EXISTS "platform",
DROP COLUMN IF EXISTS "ratedAt",
DROP COLUMN IF EXISTS "rating",
DROP COLUMN IF EXISTS "releasedAt",
DROP COLUMN IF EXISTS "review",
DROP COLUMN IF EXISTS "status",
DROP COLUMN IF EXISTS "title",
DROP COLUMN IF EXISTS "updatedAt";

-- DropTable
DROP TABLE IF EXISTS "Author";

-- DropTable
DROP TABLE IF EXISTS "BookAuthor";

-- DropTable
DROP TABLE IF EXISTS "ContentCreator";
