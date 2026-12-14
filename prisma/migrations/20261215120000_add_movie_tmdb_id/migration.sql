-- A movie's TMDB id (#285), the key its catalog lookup drafts it from. Unique
-- like the IMDb id beside it; existing movies have none.
ALTER TABLE "Movie" ADD COLUMN "tmdb_id" TEXT;

CREATE UNIQUE INDEX "Movie_tmdb_id_key" ON "Movie"("tmdb_id");
