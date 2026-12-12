import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
    runWithDbContext,
    TRUSTED_SERVICE_CONTEXT,
} from '../../src/db/request-context'
import {
    withRequestClaims,
    writeTransaction,
} from '../../src/db/with-request-claims'
import type { Rating } from '../../src/domain/rating'
import { workKind } from '../../src/domain/work-kind'
import { draftMovie } from '../../src/kinds/movies/domain'
import {
    createPrismaMovieRepository,
    movieReviewTargets,
} from '../../src/kinds/movies/prisma-repository'
import { createPrismaReviewRepository } from '../../src/reviews/prisma-repository'

const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

/**
 * Does RLS actually stop a non-admin writing? (ORR gap #7.)
 *
 * The previous version of this file pinned the *broken* posture, because at the
 * time RLS enforced nothing: the app owned every table, carried `BYPASSRLS`, and
 * no table used FORCE. `20260801120000_enforce_rls` plus the claim-propagating
 * Prisma extension changed that, so this now asserts enforcement.
 *
 * Crucially it connects as **`mcp_app`**, not as the migration owner. Testing
 * this as `postgres` would pass vacuously — the owner sails past every policy,
 * which is the exact trap the original setup fell into.
 */
const OWNER_URL = process.env.DATABASE_URL ?? ''
const APP_PASSWORD = 'rls_test_app_password'

function appUrl(): string {
    const u = new URL(OWNER_URL)
    u.username = 'mcp_app'
    u.password = APP_PASSWORD
    return u.toString()
}

describe('RLS enforcement (ORR gap #7)', () => {
    if (!RUN_DB_TESTS) {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
        return
    }

    let base: PrismaClient
    let db: any

    beforeAll(async () => {
        // Give the (NOLOGIN) app role a password for the duration of the test.
        // Production does this once during cutover; here it keeps the test
        // self-contained and avoids putting a credential in the migration.
        const owner = new pg.Client({ connectionString: OWNER_URL })
        await owner.connect()
        await owner.query(`ALTER ROLE mcp_app LOGIN PASSWORD '${APP_PASSWORD}'`)
        await owner.end()

        base = new PrismaClient({
            adapter: new PrismaPg({ connectionString: appUrl() }),
        })
        db = withRequestClaims(base)
    })

    afterAll(async () => {
        await base?.$disconnect()
        const owner = new pg.Client({ connectionString: OWNER_URL })
        await owner.connect()
        await owner.query('ALTER ROLE mcp_app NOLOGIN')
        await owner.end()
    })

    it('connects as a role that cannot bypass RLS', async () => {
        const [row] = (await base.$queryRaw`
            SELECT current_user AS role,
                   (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass
        `) as Array<{ role: string; bypass: boolean }>
        expect(row.role).toBe('mcp_app')
        expect(row.bypass).toBe(false)
    })

    it('has RLS enabled AND forced on every application table', async () => {
        const rows = (await base.$queryRaw`
            SELECT c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE '\\_%'
        `) as Array<{ name: string; enabled: boolean; forced: boolean }>

        expect(rows.length).toBeGreaterThan(0)
        // FORCE matters: without it, pointing the app back at an owner role
        // silently reopens everything.
        expect(rows.filter((r) => !r.enabled).map((r) => r.name)).toEqual([])
        expect(rows.filter((r) => !r.forced).map((r) => r.name)).toEqual([])
    })

    // What `apply_standard_rls()` gives a table (#231). A migration that
    // creates a table and doesn't call it fails here.
    it('gives every application table the read and admin-write policies', async () => {
        const rows = (await base.$queryRaw`
            SELECT c.relname::text AS name,
                   coalesce(string_agg(p.polname::text, ','), '') AS policies
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_policy p ON p.polrelid = c.oid
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE '\\_%'
            GROUP BY c.relname
        `) as Array<{ name: string; policies: string }>

        expect(rows.length).toBeGreaterThan(0)
        const wrong = rows.filter(
            (r) =>
                r.policies.split(',').sort().join(',') !==
                `${r.name}_admin_write,${r.name}_read`,
        )
        expect(wrong).toEqual([])
    })

    it('allows reads without any identity (public catalog, fast path)', async () => {
        await expect(
            db.contentCreator.findMany({ take: 1 }),
        ).resolves.toBeDefined()
    })

    it('BLOCKS a write with no identity', async () => {
        await expect(
            db.contentCreator.create({
                data: { name: 'no-context' },
            }),
        ).rejects.toThrow(/row-level security/i)
    })

    // The bug class this exists for: an authorization slip that lets a
    // non-admin through the application layer still cannot write.
    it('BLOCKS a write from a non-admin identity', async () => {
        await expect(
            runWithDbContext(
                { role: 'user', email: 'someone@example.com' },
                async () =>
                    await db.contentCreator.create({
                        data: { name: 'non-admin' },
                    }),
            ),
        ).rejects.toThrow(/row-level security/i)
    })

    it('ALLOWS a write from an admin identity', async () => {
        const created = await runWithDbContext(
            { role: 'admin', email: 'brn.dbn@gmail.com' },
            async () =>
                await db.contentCreator.create({
                    data: { name: 'admin-write' },
                }),
        )
        expect(created?.id).toBeDefined()

        await runWithDbContext(
            { role: 'admin', email: 'brn.dbn@gmail.com' },
            async () =>
                await db.contentCreator.delete({ where: { id: created.id } }),
        )
    })

    it('ALLOWS a write from the trusted service context (MCP gateway key)', async () => {
        const created = await runWithDbContext(
            { ...TRUSTED_SERVICE_CONTEXT },
            async () =>
                await db.contentCreator.create({
                    data: { name: 'service-write' },
                }),
        )
        expect(created?.id).toBeDefined()
        await runWithDbContext(
            { ...TRUSTED_SERVICE_CONTEXT },
            async () =>
                await db.contentCreator.delete({ where: { id: created.id } }),
        )
    })

    it('does not leak claims to the next call once the scope exits', async () => {
        const admin = { role: 'admin', email: 'brn.dbn@gmail.com' }
        const created = await runWithDbContext(
            admin,
            async () =>
                await db.contentCreator.create({
                    data: { name: 'scoped' },
                }),
        )
        // Same connection, no scope — must be refused again.
        await expect(
            db.contentCreator.create({
                data: { name: 'after-scope' },
            }),
        ).rejects.toThrow(/row-level security/i)
        // An old-shape row only: leave none behind for the integrity checks.
        await runWithDbContext(
            admin,
            async () =>
                await db.contentCreator.delete({ where: { id: created.id } }),
        )
    })

    // Regression guard for the footgun found during the spike: Prisma promises
    // are lazy, so a context callback that returns without awaiting executes
    // outside the scope and loses its claims.
    it('loses claims when the callback does not await (documented footgun)', async () => {
        await expect(
            runWithDbContext(
                { role: 'admin', email: 'brn.dbn@gmail.com' },
                () =>
                    db.contentCreator.create({
                        data: { name: 'unawaited' },
                    }),
            ),
        ).rejects.toThrow(/row-level security/i)
    })

    // A work is several tables written in one transaction (#232), which the
    // per-write claims above can't cover: `$writeTransaction` sets the claims
    // once, inside it. This is the client `src/db` gives the repositories.
    describe('a multi-table write through a repository', () => {
        const movies = () =>
            createPrismaMovieRepository(
                async () =>
                    new Proxy(db, {
                        get: (target, key) =>
                            key === '$writeTransaction'
                                ? writeTransaction(base)
                                : target[key],
                    }),
            )
        const draft = (title: string) =>
            draftMovie({ title, rating: 8, status: 'IN_PROGRESS' }, new Date())

        it('is BLOCKED with no identity, and leaves nothing behind', async () => {
            await expect(
                movies().create(draft('rls-tx-anonymous')),
            ).rejects.toThrow(/row-level security/i)
            const left = (await base.$queryRaw`
                SELECT count(*)::int AS n FROM "Work" WHERE title = 'rls-tx-anonymous'
            `) as Array<{ n: number }>
            expect(left[0].n).toBe(0)
        })

        it('is BLOCKED for a non-admin identity', async () => {
            await expect(
                runWithDbContext(
                    { role: 'user', email: 'someone@example.com' },
                    async () =>
                        await movies().create(draft('rls-tx-non-admin')),
                ),
            ).rejects.toThrow(/row-level security/i)
        })

        it('is ALLOWED for an admin, every table at once', async () => {
            const admin = { role: 'admin', email: 'brn.dbn@gmail.com' }
            const created = await runWithDbContext(
                admin,
                async () => await movies().create(draft('rls-tx-admin')),
            )
            expect(created).toMatchObject({
                title: 'rls-tx-admin',
                status: 'IN_PROGRESS',
                rating: 8,
            })
            await runWithDbContext(
                admin,
                async () => await movies().delete(created.id),
            )
        })

        it('reviews (#238): an admin adds one, the latest-rating filter reads it, a non-admin is BLOCKED', async () => {
            const admin = { role: 'admin', email: 'brn.dbn@gmail.com' }
            const reviews = createPrismaReviewRepository(
                new Map([['movie', movieReviewTargets()]]),
                async () =>
                    new Proxy(db, {
                        get: (target, key) =>
                            key === '$writeTransaction'
                                ? writeTransaction(base)
                                : target[key],
                    }),
            )
            const subject = (id: number) => ({ kind: workKind('movie'), id })
            const created = await runWithDbContext(
                admin,
                async () => await movies().create(draft('rls-tx-review')),
            )
            try {
                const content = {
                    rating: 3 as Rating,
                    body: null,
                    reviewedAt: new Date(),
                }
                await expect(
                    runWithDbContext(
                        { role: 'user', email: 'someone@example.com' },
                        async () =>
                            await reviews.add(subject(created.id), content),
                    ),
                ).rejects.toThrow(/row-level security/i)
                await runWithDbContext(
                    admin,
                    async () => await reviews.add(subject(created.id), content),
                )
                // The latest review (3) now hides the created one (8).
                const rated = await movies().list(
                    { minRating: 8, search: 'rls-tx-review' },
                    { limit: 10, offset: 0 },
                )
                expect(rated).toEqual([])
                expect(await movies().get(created.id)).toMatchObject({
                    rating: 3,
                })
            } finally {
                await runWithDbContext(
                    admin,
                    async () => await movies().delete(created.id),
                )
            }
        })
    })

    it('denies schema modification to the app role', async () => {
        await expect(
            base.$executeRawUnsafe('CREATE TABLE rls_should_fail (id int)'),
        ).rejects.toThrow(/permission denied/i)
    })
})
