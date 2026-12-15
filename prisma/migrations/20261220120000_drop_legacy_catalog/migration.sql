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

-- DropForeignKey
ALTER TABLE "BookAuthor" DROP CONSTRAINT "BookAuthor_authorId_fkey";

-- DropForeignKey
ALTER TABLE "BookAuthor" DROP CONSTRAINT "BookAuthor_bookId_fkey";

-- DropIndex
DROP INDEX "Book_rating_idx";

-- DropIndex. Production never had this one (it drifted from the
-- migrations; checked 2026-12-15), so only if it exists.
DROP INDEX IF EXISTS "Book_status_idx";

-- DropIndex
DROP INDEX "Book_title_idx";

-- DropIndex
DROP INDEX "Creator_legacyContentCreatorId_key";

-- DropIndex
DROP INDEX "Movie_rating_idx";

-- DropIndex
DROP INDEX "Movie_title_idx";

-- DropIndex
DROP INDEX "VideoGame_platform_idx";

-- DropIndex
DROP INDEX "VideoGame_rating_idx";

-- DropIndex
DROP INDEX "VideoGame_title_idx";

-- AlterTable
ALTER TABLE "Book" DROP COLUMN "createdAt",
DROP COLUMN "description",
DROP COLUMN "publishedAt",
DROP COLUMN "ratedAt",
DROP COLUMN "rating",
DROP COLUMN "review",
DROP COLUMN "status",
DROP COLUMN "title",
DROP COLUMN "updatedAt";

-- AlterTable
ALTER TABLE "Creator" DROP COLUMN "legacyContentCreatorId";

-- AlterTable
ALTER TABLE "Movie" DROP COLUMN "createdAt",
DROP COLUMN "description",
DROP COLUMN "ratedAt",
DROP COLUMN "rating",
DROP COLUMN "releasedAt",
DROP COLUMN "review",
DROP COLUMN "status",
DROP COLUMN "title",
DROP COLUMN "updatedAt";

-- AlterTable
ALTER TABLE "VideoGame" DROP COLUMN "createdAt",
DROP COLUMN "description",
DROP COLUMN "platform",
DROP COLUMN "ratedAt",
DROP COLUMN "rating",
DROP COLUMN "releasedAt",
DROP COLUMN "review",
DROP COLUMN "status",
DROP COLUMN "title",
DROP COLUMN "updatedAt";

-- DropTable
DROP TABLE "Author";

-- DropTable
DROP TABLE "BookAuthor";

-- DropTable
DROP TABLE "ContentCreator";
