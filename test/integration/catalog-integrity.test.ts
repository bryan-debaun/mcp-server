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
 *  - Content creators are still written to both shapes, because their old
 *    rows hand out the API's ids until #233 step 4 switches them.
 *
 * The old shape's other columns and tables stopped being written in #233
 * step 3, so they drift by design. The queries that compared them with the
 * new shape are in docs/runbooks/catalog-contract.md, run read-only against
 * production before that step deployed.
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
                  AND NOT EXISTS (SELECT 1 FROM "Album" d WHERE d."workId" = w.id)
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
})
