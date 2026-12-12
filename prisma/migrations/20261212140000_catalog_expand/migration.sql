-- The expand half of ADR 0011's normalised catalog and library (#232).
--
-- Additive only: nothing is dropped or renamed, and every existing column
-- keeps its data. The application writes both shapes and reads the new one;
-- the contract migration (#233) drops what moved here, after the website has
-- moved.
--
--   Work               what every kind of work shares (internal id)
--   Book/Movie/VideoGame  gain "workId" + "kind" and become Work's detail rows
--   VideoGamePlatform  a game's platforms (replaces VideoGame.platform)
--   LibraryEntry       my status with a work
--   Review             a dated rating and/or text about a work or a creator
--   Creator            authors and content creators, one table
--   CreatorRole        what a creator is
--   Contribution       what a creator did on a work (replaces BookAuthor)
--
-- Public ids don't change. Books, movies and games keep their own ids (Work.id
-- is internal), each Author becomes the Creator with the same id, and a content
-- creator's old id is kept in Creator."legacyContentCreatorId".
--
-- Postgres runs this whole file as one transaction, so a failure anywhere,
-- including the checks below, leaves the database as it was.
--
-- To undo it after it has applied, see docs/runbooks/catalog-expand-rollback.md.

-- ---------------------------------------------------------------------------
-- 1. Refuse out-of-range ratings rather than clamp them (ADR 0011). Nothing
--    has bounded a rating in the database until now.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    bad text;
BEGIN
    SELECT string_agg(format('%s id %s rating %s', t, id, rating), '; ')
    INTO bad
    FROM (
        SELECT 'Book' AS t, id, rating FROM "Book"
        UNION ALL SELECT 'Movie', id, rating FROM "Movie"
        UNION ALL SELECT 'VideoGame', id, rating FROM "VideoGame"
    ) r
    WHERE rating IS NOT NULL AND rating NOT BETWEEN 1 AND 10;

    IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'catalog_expand: ratings outside 1-10, fix them by hand first: %', bad;
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Types and the Work table.
-- ---------------------------------------------------------------------------
CREATE TYPE "WorkKind" AS ENUM ('BOOK', 'MOVIE', 'VIDEO_GAME');
CREATE TYPE "CreatorRoleType" AS ENUM ('AUTHOR', 'CONTENT_CREATOR');

CREATE TABLE "Work" (
    "id" SERIAL NOT NULL,
    "kind" "WorkKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "releasedOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Work_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Work_title_idx" ON "Work"("title");
-- What each detail table's (workId, kind) key points at.
CREATE UNIQUE INDEX "Work_id_kind_key" ON "Work"("id", "kind");

-- ---------------------------------------------------------------------------
-- 3. The detail tables: a Work per existing row, then the link.
--
-- The composite key (workId, kind) -> Work(id, kind), plus a CHECK on the
-- detail row's own kind, means a MOVIE work can't acquire a Book row.
-- ---------------------------------------------------------------------------
ALTER TABLE "Book" ADD COLUMN "kind" "WorkKind" NOT NULL DEFAULT 'BOOK',
                   ADD COLUMN "workId" INTEGER;
ALTER TABLE "Movie" ADD COLUMN "kind" "WorkKind" NOT NULL DEFAULT 'MOVIE',
                    ADD COLUMN "workId" INTEGER;
ALTER TABLE "VideoGame" ADD COLUMN "kind" "WorkKind" NOT NULL DEFAULT 'VIDEO_GAME',
                        ADD COLUMN "workId" INTEGER;

-- Work ids are handed out in detail-id order, books first. They are internal,
-- so the order only makes them easier to read.
UPDATE "Book" b SET "workId" = w.work_id
FROM (SELECT id, nextval(pg_get_serial_sequence('"Work"', 'id')) AS work_id
      FROM (SELECT id FROM "Book" ORDER BY id) o) w
WHERE b.id = w.id;
UPDATE "Movie" m SET "workId" = w.work_id
FROM (SELECT id, nextval(pg_get_serial_sequence('"Work"', 'id')) AS work_id
      FROM (SELECT id FROM "Movie" ORDER BY id) o) w
WHERE m.id = w.id;
UPDATE "VideoGame" g SET "workId" = w.work_id
FROM (SELECT id, nextval(pg_get_serial_sequence('"Work"', 'id')) AS work_id
      FROM (SELECT id FROM "VideoGame" ORDER BY id) o) w
WHERE g.id = w.id;

-- The stored timestamps are UTC (Prisma writes `timestamp without time zone`
-- in UTC), so `::date` keeps the calendar date and drops the time of day.
INSERT INTO "Work" ("id", "kind", "title", "description", "releasedOn", "createdAt", "updatedAt")
SELECT "workId", 'BOOK'::"WorkKind", "title", "description", "publishedAt"::date, "createdAt", "updatedAt" FROM "Book"
UNION ALL
SELECT "workId", 'MOVIE'::"WorkKind", "title", "description", "releasedAt"::date, "createdAt", "updatedAt" FROM "Movie"
UNION ALL
SELECT "workId", 'VIDEO_GAME'::"WorkKind", "title", "description", "releasedAt"::date, "createdAt", "updatedAt" FROM "VideoGame";

ALTER TABLE "Book" ALTER COLUMN "workId" SET NOT NULL,
    ADD CONSTRAINT "Book_kind_check" CHECK ("kind" = 'BOOK');
ALTER TABLE "Movie" ALTER COLUMN "workId" SET NOT NULL,
    ADD CONSTRAINT "Movie_kind_check" CHECK ("kind" = 'MOVIE');
ALTER TABLE "VideoGame" ALTER COLUMN "workId" SET NOT NULL,
    ADD CONSTRAINT "VideoGame_kind_check" CHECK ("kind" = 'VIDEO_GAME');

-- With the kind fixed per table, (workId, kind) unique is workId unique.
CREATE UNIQUE INDEX "Book_workId_kind_key" ON "Book"("workId", "kind");
CREATE UNIQUE INDEX "Movie_workId_kind_key" ON "Movie"("workId", "kind");
CREATE UNIQUE INDEX "VideoGame_workId_kind_key" ON "VideoGame"("workId", "kind");

ALTER TABLE "Book" ADD CONSTRAINT "Book_workId_kind_fkey" FOREIGN KEY ("workId", "kind") REFERENCES "Work"("id", "kind") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Movie" ADD CONSTRAINT "Movie_workId_kind_fkey" FOREIGN KEY ("workId", "kind") REFERENCES "Work"("id", "kind") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VideoGame" ADD CONSTRAINT "VideoGame_workId_kind_fkey" FOREIGN KEY ("workId", "kind") REFERENCES "Work"("id", "kind") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 4. A game's platforms.
-- ---------------------------------------------------------------------------
CREATE TABLE "VideoGamePlatform" (
    "videoGameId" INTEGER NOT NULL,
    "platform" "Platform" NOT NULL,

    CONSTRAINT "VideoGamePlatform_pkey" PRIMARY KEY ("videoGameId", "platform")
);
CREATE INDEX "VideoGamePlatform_platform_idx" ON "VideoGamePlatform"("platform");
ALTER TABLE "VideoGamePlatform" ADD CONSTRAINT "VideoGamePlatform_videoGameId_fkey" FOREIGN KEY ("videoGameId") REFERENCES "VideoGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "VideoGamePlatform" ("videoGameId", "platform")
SELECT "id", "platform" FROM "VideoGame";

-- ---------------------------------------------------------------------------
-- 5. Library entries: every existing work is in the library, with its status.
-- ---------------------------------------------------------------------------
CREATE TABLE "LibraryEntry" (
    "workId" INTEGER NOT NULL,
    "status" "ItemStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibraryEntry_pkey" PRIMARY KEY ("workId")
);
CREATE INDEX "LibraryEntry_status_idx" ON "LibraryEntry"("status");
ALTER TABLE "LibraryEntry" ADD CONSTRAINT "LibraryEntry_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "LibraryEntry" ("workId", "status", "updatedAt")
SELECT "workId", "status", "updatedAt" FROM "Book"
UNION ALL SELECT "workId", "status", "updatedAt" FROM "Movie"
UNION ALL SELECT "workId", "status", "updatedAt" FROM "VideoGame";

-- ---------------------------------------------------------------------------
-- 6. Creators. Each Author keeps its id; content creators get new ids after
--    the highest author's, in their old id order, and keep the old id.
-- ---------------------------------------------------------------------------
CREATE TABLE "Creator" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "bio" TEXT,
    "website" TEXT,
    "legacyContentCreatorId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Creator_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Creator_legacyContentCreatorId_key" ON "Creator"("legacyContentCreatorId");
CREATE INDEX "Creator_name_idx" ON "Creator"("name");

CREATE TABLE "CreatorRole" (
    "creatorId" INTEGER NOT NULL,
    "role" "CreatorRoleType" NOT NULL,

    CONSTRAINT "CreatorRole_pkey" PRIMARY KEY ("creatorId", "role")
);
CREATE INDEX "CreatorRole_role_idx" ON "CreatorRole"("role");
ALTER TABLE "CreatorRole" ADD CONSTRAINT "CreatorRole_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Creator" ("id", "name", "bio", "website", "createdAt", "updatedAt")
SELECT "id", "name", "bio", "website", "createdAt", "updatedAt" FROM "Author";

-- Past the highest author id, so new creators can't take one. `false`: the
-- next nextval returns exactly this value.
SELECT setval(pg_get_serial_sequence('"Creator"', 'id'),
              COALESCE((SELECT MAX("id") FROM "Creator"), 0) + 1, false);

INSERT INTO "Creator" ("name", "bio", "website", "legacyContentCreatorId", "createdAt", "updatedAt")
SELECT "name", "description", "website", "id", "createdAt", "updatedAt"
FROM "ContentCreator" ORDER BY "id";

INSERT INTO "CreatorRole" ("creatorId", "role")
SELECT "id", 'AUTHOR'::"CreatorRoleType" FROM "Author"
UNION ALL
SELECT "id", 'CONTENT_CREATOR'::"CreatorRoleType" FROM "Creator" WHERE "legacyContentCreatorId" IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. Contributions, from BookAuthor. An author's creator id is its own id.
-- ---------------------------------------------------------------------------
CREATE TABLE "Contribution" (
    "workId" INTEGER NOT NULL,
    "creatorId" INTEGER NOT NULL,
    "role" "CreatorRoleType" NOT NULL,

    CONSTRAINT "Contribution_pkey" PRIMARY KEY ("workId", "creatorId", "role")
);
CREATE INDEX "Contribution_creatorId_idx" ON "Contribution"("creatorId");
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Contribution" ADD CONSTRAINT "Contribution_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Contribution" ("workId", "creatorId", "role")
SELECT b."workId", ba."authorId", 'AUTHOR'::"CreatorRoleType"
FROM "BookAuthor" ba JOIN "Book" b ON b."id" = ba."bookId";

-- ---------------------------------------------------------------------------
-- 8. Reviews: one per work that has a rating or review text, dated when it
--    was rated, or when the row last changed if it never was.
-- ---------------------------------------------------------------------------
CREATE TABLE "Review" (
    "id" SERIAL NOT NULL,
    "workId" INTEGER,
    "creatorId" INTEGER,
    "rating" INTEGER,
    "body" TEXT,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id"),
    -- Exactly one subject (the "exclusive arc").
    CONSTRAINT "Review_one_subject_check" CHECK (num_nonnulls("workId", "creatorId") = 1),
    CONSTRAINT "Review_rating_check" CHECK ("rating" BETWEEN 1 AND 10),
    CONSTRAINT "Review_not_empty_check" CHECK ("rating" IS NOT NULL OR "body" IS NOT NULL)
);
CREATE INDEX "Review_workId_reviewedAt_idx" ON "Review"("workId", "reviewedAt" DESC);
CREATE INDEX "Review_creatorId_reviewedAt_idx" ON "Review"("creatorId", "reviewedAt" DESC);
ALTER TABLE "Review" ADD CONSTRAINT "Review_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Review" ("workId", "rating", "body", "reviewedAt", "createdAt", "updatedAt")
SELECT "workId", "rating", "review", COALESCE("ratedAt", "updatedAt"), COALESCE("ratedAt", "updatedAt"), "updatedAt"
FROM (
    SELECT "workId", "rating", "review", "ratedAt", "updatedAt" FROM "Book"
    UNION ALL SELECT "workId", "rating", "review", "ratedAt", "updatedAt" FROM "Movie"
    UNION ALL SELECT "workId", "rating", "review", "ratedAt", "updatedAt" FROM "VideoGame"
) w
WHERE "rating" IS NOT NULL OR "review" IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 9. Check the backfill before committing to it.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    details bigint := (SELECT count(*) FROM "Book") + (SELECT count(*) FROM "Movie") + (SELECT count(*) FROM "VideoGame");
    reviewed bigint := (SELECT count(*) FROM "Book" WHERE "rating" IS NOT NULL OR "review" IS NOT NULL)
                     + (SELECT count(*) FROM "Movie" WHERE "rating" IS NOT NULL OR "review" IS NOT NULL)
                     + (SELECT count(*) FROM "VideoGame" WHERE "rating" IS NOT NULL OR "review" IS NOT NULL);
BEGIN
    IF (SELECT count(*) FROM "Work") <> details THEN
        RAISE EXCEPTION 'catalog_expand: % works for % detail rows', (SELECT count(*) FROM "Work"), details;
    END IF;
    IF (SELECT count(*) FROM "LibraryEntry") <> details THEN
        RAISE EXCEPTION 'catalog_expand: library entries do not match works';
    END IF;
    IF (SELECT count(*) FROM "Review") <> reviewed THEN
        RAISE EXCEPTION 'catalog_expand: reviews do not match rated or reviewed rows';
    END IF;
    IF (SELECT count(*) FROM "Contribution") <> (SELECT count(*) FROM "BookAuthor") THEN
        RAISE EXCEPTION 'catalog_expand: contributions do not match BookAuthor';
    END IF;
    IF (SELECT count(*) FROM "Creator") <> (SELECT count(*) FROM "Author") + (SELECT count(*) FROM "ContentCreator") THEN
        RAISE EXCEPTION 'catalog_expand: creators do not match authors plus content creators';
    END IF;
    IF (SELECT count(*) FROM "VideoGamePlatform") <> (SELECT count(*) FROM "VideoGame") THEN
        RAISE EXCEPTION 'catalog_expand: platforms do not match video games';
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Row-level security, as every table has it (#231).
-- ---------------------------------------------------------------------------
SELECT apply_standard_rls('"Work"');
SELECT apply_standard_rls('"VideoGamePlatform"');
SELECT apply_standard_rls('"LibraryEntry"');
SELECT apply_standard_rls('"Review"');
SELECT apply_standard_rls('"Creator"');
SELECT apply_standard_rls('"CreatorRole"');
SELECT apply_standard_rls('"Contribution"');
