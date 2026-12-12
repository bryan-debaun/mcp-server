import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma } from '../../src/db'
import { createPrismaAuthorRepository } from '../../src/kinds/authors/prisma-repository'
import { draftBook } from '../../src/kinds/books/domain'
import { createPrismaBookRepository } from '../../src/kinds/books/prisma-repository'
import { authorRepositoryContract } from '../kinds/authors/repository-contract'
import { removeTaggedCatalogRows } from './helpers/catalog-cleanup'

// The AuthorRepository contract (#230) against real Postgres, in the
// db-integration job. The database is shared with the seed data, so every row
// this creates carries a per-run tag and is removed afterwards.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('AuthorRepository contract: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    // One prefix per run (for cleanup), one tag per test (for isolation).
    const runTag = `contract-${randomUUID().slice(0, 8)}`
    let testSeq = 0

    afterAll(() => removeTaggedCatalogRows(runTag))

    authorRepositoryContract('Prisma', async () => {
        await initPrisma()
        return {
            repo: createPrismaAuthorRepository(),
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
            // Through the book repository, so the link exists in both
            // shapes, as the API would leave it (#232).
            async link(authorId, title) {
                const book = await createPrismaBookRepository().create(
                    draftBook({ title, authorIds: [authorId] }, new Date()),
                )
                return { id: book.id, title: book.title }
            },
        }
    })
}
