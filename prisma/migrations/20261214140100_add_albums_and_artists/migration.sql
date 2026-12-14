-- Music (#279): albums and artists.
--
-- An album is a Work of kind ALBUM with a detail row here, like Book, Movie
-- and VideoGame, but with no old-shape columns: it was born after the expand
-- migration (#232), so there is nothing for #233 to drop. An artist is a
-- Creator with the ARTIST role; its albums are ARTIST contributions.

-- CreateEnum
CREATE TYPE "AlbumType" AS ENUM ('ALBUM', 'EP', 'SINGLE', 'COMPILATION', 'LIVE');

-- CreateTable
CREATE TABLE "Album" (
    "id" SERIAL NOT NULL,
    "albumType" "AlbumType" NOT NULL DEFAULT 'ALBUM',
    "spotifyId" TEXT,
    "coverUrl" TEXT,
    "workId" INTEGER NOT NULL,
    "kind" "WorkKind" NOT NULL DEFAULT 'ALBUM',
    CONSTRAINT "Album_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Album_kind_check" CHECK ("kind" = 'ALBUM')
);

-- CreateIndex
CREATE UNIQUE INDEX "Album_spotifyId_key" ON "Album"("spotifyId");

-- With the kind fixed, (workId, kind) unique is workId unique.
-- CreateIndex
CREATE UNIQUE INDEX "Album_workId_kind_key" ON "Album"("workId", "kind");

-- AddForeignKey
ALTER TABLE "Album" ADD CONSTRAINT "Album_workId_kind_fkey" FOREIGN KEY ("workId", "kind") REFERENCES "Work"("id", "kind") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Creator" ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "spotifyId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Creator_spotifyId_key" ON "Creator"("spotifyId");

SELECT apply_standard_rls('"Album"');
