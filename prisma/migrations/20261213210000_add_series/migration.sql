-- Series: a kind's entries grouped and ordered, reviewable as a whole (#274).
--
-- A series belongs to one kind. A work's place in one is three columns, all
-- null when it's in none: `seriesId`, `seriesKind` and `seriesPosition`.
-- `seriesKind` repeats the work's own `kind` (a CHECK below), so the
-- composite key (seriesId, seriesKind) -> Series(id, kind) means a book can
-- only be in a book series: the same trick as the detail tables' keys.

-- CreateTable
CREATE TABLE "Series" (
    "id" SERIAL NOT NULL,
    "kind" "WorkKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Series_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Series_id_kind_key" ON "Series"("id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Series_kind_title_key" ON "Series"("kind", "title");

-- AlterTable
ALTER TABLE "Work" ADD COLUMN     "seriesId" INTEGER,
ADD COLUMN     "seriesKind" "WorkKind",
ADD COLUMN     "seriesPosition" INTEGER;

-- A position is unique within a series. NULLs are distinct, so any number
-- of works can be in no series, or in one with no position.
-- CreateIndex
CREATE UNIQUE INDEX "Work_seriesId_seriesPosition_key" ON "Work"("seriesId", "seriesPosition");

-- Deleting a series with entries is refused; the repository unlinks them
-- first, in the same transaction.
-- AddForeignKey
ALTER TABLE "Work" ADD CONSTRAINT "Work_seriesId_seriesKind_fkey" FOREIGN KEY ("seriesId", "seriesKind") REFERENCES "Series"("id", "kind") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Work"
    -- The series is of the work's own kind.
    ADD CONSTRAINT "Work_series_kind_check"
        CHECK ("seriesKind" IS NULL OR "seriesKind" = "kind"),
    -- Both or neither: with one null, the composite key isn't checked.
    ADD CONSTRAINT "Work_series_pair_check"
        CHECK (("seriesId" IS NULL) = ("seriesKind" IS NULL)),
    -- A position needs a series, and counts from 1.
    ADD CONSTRAINT "Work_series_position_check"
        CHECK ("seriesPosition" IS NULL
               OR ("seriesId" IS NOT NULL AND "seriesPosition" >= 1));

-- A series can be reviewed: the review's exclusive arc gains a third side.
-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "seriesId" INTEGER;

-- CreateIndex
CREATE INDEX "Review_seriesId_reviewedAt_idx" ON "Review"("seriesId", "reviewedAt" DESC);

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Review" DROP CONSTRAINT "Review_one_subject_check";
ALTER TABLE "Review" ADD CONSTRAINT "Review_one_subject_check"
    CHECK (num_nonnulls("workId", "creatorId", "seriesId") = 1);

SELECT apply_standard_rls('"Series"');
