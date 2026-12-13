import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma } from '../../src/db'
import { draftAuthor } from '../../src/kinds/authors/domain'
import { createPrismaAuthorRepository } from '../../src/kinds/authors/prisma-repository'
import { createPrismaBookRepository } from '../../src/kinds/books/prisma-repository'
import { bookRepositoryContract } from '../kinds/books/repository-contract'
import { removeTaggedCatalogRows } from './helpers/catalog-cleanup'
import { prismaSeriesSource } from './helpers/series-source'

// The BookRepository contract (#228) against real Postgres, in the
// db-integration job. The database is shared with the seed data, so every row
// this creates carries a per-run tag and is removed afterwards.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('BookRepository contract: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    // One prefix per run (for cleanup), one tag per test (for isolation: the
    // rows of earlier tests stay in the table until afterAll, and a list
    // filtered by the run prefix alone would see them).
    const runTag = `contract-${randomUUID().slice(0, 8)}`
    let testSeq = 0

    afterAll(() => removeTaggedCatalogRows(runTag))

    bookRepositoryContract('Prisma', async () => {
        await initPrisma()
        return {
            repo: createPrismaBookRepository(),
            // Through the author repository, so the author exists in both
            // shapes, as the API would leave it (#232).
            addAuthor: async (name) =>
                (
                    await createPrismaAuthorRepository().create(
                        draftAuthor({ name }),
                    )
                ).id,
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
            series: prismaSeriesSource('book'),
        }
    })
}
