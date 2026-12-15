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
 *  - Every `Creator` holds a role. A kind finds its creators by role, so one
 *    without any is out of reach of every tool and route.
 *
 * The old shape stopped being written in #233 (steps 3 and 4), so it drifts
 * by design. The queries that compared it with the new shape are in
 * docs/runbooks/catalog-contract.md, run read-only against production before
 * each step deployed.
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

    it('gives every creator a role', async () => {
        expect(
            await offenders(`
                SELECT c.id FROM "Creator" c
                WHERE NOT EXISTS (SELECT 1 FROM "CreatorRole" r WHERE r."creatorId" = c.id)
            `),
        ).toEqual([])
    })
})
