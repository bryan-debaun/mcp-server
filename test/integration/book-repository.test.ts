import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma, prisma, registerPrismaModel } from '../../src/db'
import { createPrismaBookRepository } from '../../src/kinds/books/prisma-repository'
import { bookRepositoryContract } from '../kinds/books/repository-contract'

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

    afterAll(async () => {
        await initPrisma()
        // Authors and books are kinds now, so their models are registered on
        // use (#230).
        registerPrismaModel('author')
        registerPrismaModel('book')
        await prisma.book.deleteMany({ where: { title: { contains: runTag } } })
        await prisma.author.deleteMany({
            where: { name: { contains: runTag } },
        })
    })

    bookRepositoryContract('Prisma', async () => {
        await initPrisma()
        registerPrismaModel('author')
        registerPrismaModel('book')
        return {
            repo: createPrismaBookRepository(),
            addAuthor: async (name) =>
                (await prisma.author.create({ data: { name } })).id,
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
        }
    })
}
