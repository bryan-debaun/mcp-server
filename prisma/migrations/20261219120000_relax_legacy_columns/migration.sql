-- #233 step 3: the code stops writing the old shape's columns.
--
-- These are the old-shape columns that are NOT NULL with no default. With
-- the fields gone from schema.prisma, a new detail row leaves them empty, so
-- they must accept NULL. (createdAt and status have defaults, so they're
-- fine.) Nothing is dropped: the revision still serving while this one boots
-- reads and writes these columns, and a later migration drops them once no
-- running code knows them.
ALTER TABLE "Book"
    ALTER COLUMN "title" DROP NOT NULL,
    ALTER COLUMN "updatedAt" DROP NOT NULL;

ALTER TABLE "Movie"
    ALTER COLUMN "title" DROP NOT NULL,
    ALTER COLUMN "updatedAt" DROP NOT NULL;

ALTER TABLE "VideoGame"
    ALTER COLUMN "title" DROP NOT NULL,
    ALTER COLUMN "updatedAt" DROP NOT NULL,
    ALTER COLUMN "platform" DROP NOT NULL;
