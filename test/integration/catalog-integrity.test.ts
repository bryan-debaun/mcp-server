import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

/**
 * The catalog's invariants that the schema can't state (#232), checked over
 * the whole database: the seed, the backfill and whatever the earlier
 * integration files wrote through the repositories (they run one at a time).
 *
 *  - Every `Work` has its detail row. The database can't require one: that
 *    would take a deferred trigger, and ADR 0011 chose a test instead.
 *  - While the expand is live, the old and new shapes agree. The API reads
 *    the new shape, so a disagreement means the old shape, which #233 drops,
 *    is the one that's wrong; either way the dual write has a bug.
 *
 * Each query returns the offending rows, so a failure names them.
 */
describe('catalog integrity (#232)', () => {
    if (!RUN_DB_TESTS) {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
        return
    }

    let db: pg.Client
    const offenders = async (sql: string) => (await db.query(sql)).rows

    beforeAll(async () => {
        db = new pg.Client({ connectionString: process.env.DATABASE_URL })
        await db.connect()
    })
    afterAll(async () => {
        await db?.end()
    })

    it('has no Work without its detail row', async () => {
        expect(
            await offenders(`
                SELECT w.id, w.kind::text FROM "Work" w
                WHERE NOT EXISTS (SELECT 1 FROM "Book" d WHERE d."workId" = w.id)
                  AND NOT EXISTS (SELECT 1 FROM "Movie" d WHERE d."workId" = w.id)
                  AND NOT EXISTS (SELECT 1 FROM "VideoGame" d WHERE d."workId" = w.id)
            `),
        ).toEqual([])
    })

    it('gives every work a library entry', async () => {
        expect(
            await offenders(`
                SELECT w.id FROM "Work" w
                WHERE NOT EXISTS (SELECT 1 FROM "LibraryEntry" e WHERE e."workId" = w.id)
            `),
        ).toEqual([])
    })

    // The old row's fields against its work, library entry and what it shows
    // of its reviews: the newest rating and the newest text (#238).
    for (const [table, released] of [
        ['Book', 'publishedAt'],
        ['Movie', 'releasedAt'],
        ['VideoGame', 'releasedAt'],
    ]) {
        it(`keeps ${table}'s old columns equal to the new shape`, async () => {
            expect(
                await offenders(`
                    SELECT d.id FROM "${table}" d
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
                       OR d."${released}"::date IS DISTINCT FROM w."releasedOn"
                       OR d.status IS DISTINCT FROM e.status
                       OR d.rating IS DISTINCT FROM r.rating
                       OR d.review IS DISTINCT FROM t.body
                       OR (d.rating IS NOT NULL AND d."ratedAt" IS NOT NULL
                           AND d."ratedAt" IS DISTINCT FROM r."reviewedAt")
                `),
            ).toEqual([])
        })
    }

    it("keeps each game's platform as its one platform row", async () => {
        expect(
            await offenders(`
                SELECT g.id FROM "VideoGame" g
                WHERE (SELECT array_agg(p.platform) FROM "VideoGamePlatform" p
                       WHERE p."videoGameId" = g.id) IS DISTINCT FROM ARRAY[g.platform]
            `),
        ).toEqual([])
    })

    it('makes every Author the Creator with its id, and the other way round', async () => {
        expect(
            await offenders(`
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
                  AND NOT EXISTS (SELECT 1 FROM "Author" a WHERE a.id = r."creatorId")
            `),
        ).toEqual([])
    })

    it('keeps every content creator as a Creator holding its old id', async () => {
        expect(
            await offenders(`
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
                                  WHERE cc.id = c."legacyContentCreatorId")
            `),
        ).toEqual([])
    })

    it('keeps BookAuthor and the AUTHOR contributions the same set', async () => {
        expect(
            await offenders(`
                (SELECT b."workId", ba."authorId" AS "creatorId" FROM "BookAuthor" ba
                 JOIN "Book" b ON b.id = ba."bookId"
                 EXCEPT
                 SELECT "workId", "creatorId" FROM "Contribution" WHERE role = 'AUTHOR')
                UNION ALL
                (SELECT "workId", "creatorId" FROM "Contribution" WHERE role = 'AUTHOR'
                 EXCEPT
                 SELECT b."workId", ba."authorId" FROM "BookAuthor" ba
                 JOIN "Book" b ON b.id = ba."bookId")
            `),
        ).toEqual([])
    })
})
