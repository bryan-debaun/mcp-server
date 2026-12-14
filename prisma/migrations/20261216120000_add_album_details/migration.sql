-- An album's barcode and MusicBrainz release group (#284), each unique like the
-- Spotify id beside them; existing albums have neither.
ALTER TABLE "Album" ADD COLUMN "upc" TEXT,
ADD COLUMN "musicbrainzId" TEXT;

CREATE UNIQUE INDEX "Album_upc_key" ON "Album"("upc");

CREATE UNIQUE INDEX "Album_musicbrainzId_key" ON "Album"("musicbrainzId");

-- Its track list, from one representative release of the group.
CREATE TABLE "AlbumTrack" (
    "id" SERIAL NOT NULL,
    "albumId" INTEGER NOT NULL,
    "disc" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "lengthMs" INTEGER,
    "isrc" TEXT,
    CONSTRAINT "AlbumTrack_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AlbumTrack_albumId_disc_position_key" ON "AlbumTrack"("albumId", "disc", "position");

ALTER TABLE "AlbumTrack" ADD CONSTRAINT "AlbumTrack_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "Album"("id") ON DELETE CASCADE ON UPDATE CASCADE;

SELECT apply_standard_rls('"AlbumTrack"');
