import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runSeed } from '../prisma/seed'

/** Minimal mock of the Prisma models runSeed touches. */
function makeDb() {
    return {
        profile: {
            findUnique: vi.fn().mockResolvedValue(null),
            upsert: vi.fn().mockResolvedValue({ id: 'uuid' }),
        },
        article: {
            upsert: vi.fn().mockResolvedValue({ id: 1, slug: 'cptsd' }),
        },
        $executeRawUnsafe: vi.fn().mockResolvedValue(undefined),
    }
}

/** The catalog repositories the sample data goes through (#232). */
function makeCatalog() {
    const repo = () => ({
        list: vi.fn(),
        get: vi.fn(),
        create: vi.fn(async (draft: object) => ({ id: 1, ...draft })),
        update: vi.fn(),
        delete: vi.fn(),
    })
    return {
        authors: repo(),
        books: repo(),
        movies: repo(),
        videoGames: repo(),
        contentCreators: repo(),
    }
}

describe('seed: canonical content always ensured (#120 / migrate-on-deploy)', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})
    })
    afterEach(() => vi.restoreAllMocks())

    it('upserts the CPTSD article even when the DB is already seeded (sample data skipped)', async () => {
        const db = makeDb()
        // Simulate an already-seeded DB: the admin profile exists.
        db.profile.findUnique.mockResolvedValue({
            id: 'x',
            email: 'brn.dbn@gmail.com',
        })

        const catalog = makeCatalog()
        await runSeed(db, catalog as any)

        expect(db.article.upsert).toHaveBeenCalledWith(
            expect.objectContaining({ where: { slug: 'cptsd' } }),
        )
        // Bulk sample data must be short-circuited (ADR-0008).
        expect(catalog.books.create).not.toHaveBeenCalled()
        expect(db.profile.upsert).not.toHaveBeenCalled()
    })

    it('seeds the article AND sample data on a fresh DB', async () => {
        const db = makeDb() // profile.findUnique → null (not seeded)

        const catalog = makeCatalog()
        await runSeed(db, catalog as any)

        expect(db.article.upsert).toHaveBeenCalled()
        // Through the repositories, so the sample data is written as the API
        // writes it (both shapes while #232's expand is live).
        expect(catalog.books.create).toHaveBeenCalledTimes(3)
        expect(catalog.books.create).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'The Way of Kings',
                rating: 10,
                authorIds: [1],
            }),
        )
        expect(catalog.videoGames.create).toHaveBeenCalledTimes(3)
        expect(db.profile.upsert).toHaveBeenCalled()
    })

    it('does not throw if the Article table is not migrated yet', async () => {
        const db = makeDb()
        db.profile.findUnique.mockResolvedValue({ id: 'x' })
        db.article.upsert.mockRejectedValue(
            new Error('relation "Article" does not exist'),
        )

        await expect(runSeed(db, makeCatalog() as any)).resolves.not.toThrow()
    })
})
