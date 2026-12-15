# Catalog contract (#233): checking the old shape before it's abandoned

The expand migration (#232) wrote every book, movie and game twice: once in the new shape (`Work`, `LibraryEntry`, `Review`, `Contribution`, `Creator`, `VideoGamePlatform`), and once in the old shape (every field on the kind's own row, plus `Author` and `BookAuthor`). Reads have come from the new shape since then.

From #233 step 3, the old shape is no longer written, and its columns drift by design. The drop migration then removes them for good. So the last moment to confirm the new shape holds everything is **before step 3 deploys**. The queries below make that comparison.

## Before deploying step 3

1. **Snapshot.** `pnpm db:snapshot` takes a `pg_dump` (see `scripts/db-snapshot.ts`). The dump includes private data (résumé contact details, download-request emails), so keep it somewhere private and delete it once the contract migration is settled.
2. **Compare.** Run each query below **read-only** against production. Each one returns the offending rows, so an empty result is a pass.
3. **If any query returns rows**, don't deploy. The API has shown the new shape all along, so an offending row usually means the old shape was wrong, not the data the site shows. Still, look at each row before deciding the old value doesn't matter.

### Each detail row's old columns against the new shape

For each table and its release-date column (`Book` with `publishedAt`, `Movie` with `releasedAt`, `VideoGame` with `releasedAt`), substitute `<table>` and `<released>`:

```sql
SELECT d.id FROM "<table>" d
JOIN "Work" w ON w.id = d."workId"
LEFT JOIN "LibraryEntry" e ON e."workId" = w.id
LEFT JOIN LATERAL (
    SELECT r.rating, r."reviewedAt" FROM "Review" r
    WHERE r."workId" = w.id AND r.rating IS NOT NULL
    ORDER BY r."reviewedAt" DESC, r.id DESC LIMIT 1
) r ON true
LEFT JOIN LATERAL (
    SELECT t.body FROM "Review" t
    WHERE t."workId" = w.id AND t.body IS NOT NULL
    ORDER BY t."reviewedAt" DESC, t.id DESC LIMIT 1
) t ON true
WHERE d.title IS DISTINCT FROM w.title
   OR d.description IS DISTINCT FROM w.description
   OR d."<released>"::date IS DISTINCT FROM w."releasedOn"
   OR d.status IS DISTINCT FROM e.status
   OR d.rating IS DISTINCT FROM r.rating
   OR d.review IS DISTINCT FROM t.body
   OR (d.rating IS NOT NULL AND d."ratedAt" IS NOT NULL
       AND d."ratedAt" IS DISTINCT FROM r."reviewedAt");
```

### Each game's old platform is the first of its platforms

Since step 1 (`platforms`), a game can have several, and the old column holds the first in enum order.

```sql
SELECT g.id FROM "VideoGame" g
WHERE g.platform IS DISTINCT FROM (
    SELECT p.platform FROM "VideoGamePlatform" p
    WHERE p."videoGameId" = g.id ORDER BY p.platform LIMIT 1);
```

### Every Author is the Creator with its id, and the other way round

```sql
SELECT a.id, 'author without its creator' AS problem FROM "Author" a
LEFT JOIN "Creator" c ON c.id = a.id
LEFT JOIN "CreatorRole" r ON r."creatorId" = c.id AND r.role = 'AUTHOR'
WHERE r."creatorId" IS NULL
   OR c.name IS DISTINCT FROM a.name
   OR c.bio IS DISTINCT FROM a.bio
   OR c.website IS DISTINCT FROM a.website
UNION ALL
SELECT r."creatorId", 'author creator without its Author' FROM "CreatorRole" r
WHERE r.role = 'AUTHOR'
  AND NOT EXISTS (SELECT 1 FROM "Author" a WHERE a.id = r."creatorId");
```

### BookAuthor and the AUTHOR contributions are the same set

```sql
(SELECT b."workId", ba."authorId" AS "creatorId" FROM "BookAuthor" ba
 JOIN "Book" b ON b.id = ba."bookId"
 EXCEPT
 SELECT "workId", "creatorId" FROM "Contribution" WHERE role = 'AUTHOR')
UNION ALL
(SELECT "workId", "creatorId" FROM "Contribution" WHERE role = 'AUTHOR'
 EXCEPT
 SELECT b."workId", ba."authorId" FROM "BookAuthor" ba
 JOIN "Book" b ON b.id = ba."bookId");
```

Content creators weren't on this list: step 3 still wrote them to both shapes. They're checked before step 4.

## Before deploying step 4

Step 4 (client 2.0) stops writing the old `ContentCreator` table and addresses content creators by `Creator.id`, so the old table and `Creator.legacyContentCreatorId` drift from then on. Run this **read-only** against production first; an empty result is a pass:

```sql
SELECT cc.id, 'content creator without its creator' AS problem
FROM "ContentCreator" cc
LEFT JOIN "Creator" c ON c."legacyContentCreatorId" = cc.id
LEFT JOIN "CreatorRole" r ON r."creatorId" = c.id AND r.role = 'CONTENT_CREATOR'
WHERE r."creatorId" IS NULL
   OR c.name IS DISTINCT FROM cc.name
   OR c.bio IS DISTINCT FROM cc.description
   OR c.website IS DISTINCT FROM cc.website
UNION ALL
SELECT r."creatorId", 'content-creator creator without its old row'
FROM "CreatorRole" r JOIN "Creator" c ON c.id = r."creatorId"
WHERE r.role = 'CONTENT_CREATOR'
  AND NOT EXISTS (SELECT 1 FROM "ContentCreator" cc
                  WHERE cc.id = c."legacyContentCreatorId");
```

The ids change value, which no schema diff can see: a URL or bookmark holding an old content-creator id stops resolving (decided on #233: they 404, with no redirect).

## After step 4: the drop

The old columns' `NOT NULL`s were relaxed in step 3 (`20261219120000_relax_legacy_columns`). New rows left them empty, existing rows kept whatever they held when each step deployed, and nothing read them. Once step 4 was live, no running revision knew the old shape, so `20261220120000_drop_legacy_catalog` drops it: the per-kind columns and their indexes, the `Author`, `BookAuthor` and `ContentCreator` tables, and `Creator.legacyContentCreatorId`. It was generated with `prisma migrate diff` from a migrated database to `schema.prisma`.

Before deploying it:

1. **Snapshot.** `pnpm db:snapshot`. The drop can't be undone from the old tables, so this dump is the only way back. Keep it private (it holds private data), and delete it once you're sure nothing is missed.
2. **Check that production has what the migration drops.** Run `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` against production (read-only: it only reads the catalog). It should print the same statements as the migration and nothing else. Production has drifted from its migrations before (see [catalog-expand-rollback.md](catalog-expand-rollback.md)), and a drop of something that isn't there fails the deploy. A failed deploy keeps the previous revision serving, but Prisma doesn't roll the migration back as a whole: the statements before the failure stay applied, and `prisma migrate resolve --rolled-back` is needed before the next deploy.

**What happened (2026-12-15).** The pre-deploy check ran after #300 had merged. Production lacked `Book_status_idx`, and the first attempt failed on it, having already dropped both `BookAuthor` foreign keys and `Book_rating_idx`. Nothing the running code used was touched. #301 made every drop `IF EXISTS`, so the migration runs from that state. The recovery was rehearsed locally first: the same failure, then `migrate resolve --rolled-back`, then the fixed migration, leaving no drift.

After it deploys, the deep health check (`/healthz?deep=1`) should report no pending migrations, and reads of each kind should work.

## Results

| Step | Checked | Result |
|---|---|---|
| 3 | 2026-12-15, while step 1's revision still served | Books 18, movies 9, games 15, platforms 15, authors 3, book-author links 18: no offending rows |
| 4 | 2026-12-15 16:46 UTC, while step 3's revision still served | Content creators 4: no offending rows; the old table last written 2026-12-14 |
