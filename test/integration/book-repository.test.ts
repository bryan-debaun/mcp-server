import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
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
    const tag = `contract-${randomUUID().slice(0, 8)}`

    afterAll(async () => {
        await initPrisma()
        await prisma.book.deleteMany({ where: { title: { contains: tag } } })
        await prisma.author.deleteMany({ where: { name: { contains: tag } } })
    })

    bookRepositoryContract('Prisma', async () => {
        await initPrisma()
        return {
            repo: createPrismaBookRepository(),
            addAuthor: async (name) =>
                (await prisma.author.create({ data: { name } })).id,
            tag,
            missingId: 2_000_000_000,
        }
    })
}
