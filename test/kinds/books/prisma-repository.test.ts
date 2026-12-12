import { describe, expect, it, vi } from 'vitest'

// No database here: a fake client stands in, so these tests pin how Prisma's
// failures become domain errors, and that a missing database is "unavailable"
// rather than an empty list (#228).

vi.mock('../../../src/db/index', () => ({
    prisma: { book: { findMany: vi.fn(async () => []) } },
    initPrisma: vi.fn(async () => {}),
    databaseUnavailableReason: vi.fn(() => 'DATABASE_URL not configured'),
    // Books register their models on first use (#230).
    registerPrismaModel: vi.fn(),
}))

import {
    ConflictError,
    NotFoundError,
    UnavailableError,
    ValidationError,
} from '../../../src/domain/errors'
import { createPrismaBookRepository } from '../../../src/kinds/books/prisma-repository'

const page = { limit: 10, offset: 0 }

function failingWith(error: unknown) {
    const fail = vi.fn(async () => {
        throw error
    })
    const model = {
        findMany: fail,
        findUnique: fail,
        findFirst: fail,
        create: fail,
        createMany: fail,
        update: fail,
        upsert: fail,
        delete: fail,
        deleteMany: fail,
    }
    const db: any = { book: model, work: model, contribution: model }
    // Writes run in a transaction (#232); this one hands back the same fake.
    db.$transaction = (fn: (tx: any) => Promise<unknown>) => fn(db)
    return createPrismaBookRepository(async () => db)
}

describe('Prisma BookRepository', () => {
    it('refuses the no-database stub: list is "unavailable", not empty', async () => {
        // The shared client source sees src/db's stub reason.
        const repo = createPrismaBookRepository()
        await expect(repo.list({}, page)).rejects.toBeInstanceOf(
            UnavailableError,
        )
        await expect(repo.list({}, page)).rejects.toThrow(
            'Database unavailable: DATABASE_URL not configured',
        )
    })

    it('translates a missing record (P2025) to NotFoundError', async () => {
        const repo = failingWith({ code: 'P2025' })
        await expect(repo.update(4, { title: 'x' })).rejects.toBeInstanceOf(
            NotFoundError,
        )
        await expect(repo.delete(4)).rejects.toThrow('Book not found')
    })

    it('translates a unique violation (P2002) to ConflictError', async () => {
        const repo = failingWith({ code: 'P2002' })
        await expect(repo.update(4, { isbn: '1' })).rejects.toBeInstanceOf(
            ConflictError,
        )
    })

    it('translates a foreign-key violation (P2003) to ValidationError', async () => {
        const repo = failingWith({ code: 'P2003' })
        await expect(
            repo.update(4, { authorIds: [77] }),
        ).rejects.toBeInstanceOf(ValidationError)
    })

    it('translates connection failures to UnavailableError without leaking detail', async () => {
        for (const err of [
            { code: 'P1001', message: 'Cannot reach db.internal:5432' },
            {
                name: 'PrismaClientInitializationError',
                message: 'secret host',
            },
        ]) {
            const repo = failingWith(err)
            const failure = repo.list({}, page)
            await expect(failure).rejects.toBeInstanceOf(UnavailableError)
            await expect(failure).rejects.toThrow(
                'Database unavailable: connection failed',
            )
        }
    })

    it('passes unknown errors through untouched', async () => {
        const boom = new Error('boom')
        await expect(failingWith(boom).get(1)).rejects.toBe(boom)
    })
})
