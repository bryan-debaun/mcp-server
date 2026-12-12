import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma, prisma, registerPrismaModel } from '../../src/db'
import { createPrismaAuthorRepository } from '../../src/kinds/authors/prisma-repository'
import { authorRepositoryContract } from '../kinds/authors/repository-contract'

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

    afterAll(async () => {
        await initPrisma()
        registerPrismaModel('author')
        registerPrismaModel('book')
        // Links go with either side (onDelete: Cascade).
        await prisma.book.deleteMany({ where: { title: { contains: runTag } } })
        await prisma.author.deleteMany({
            where: { name: { contains: runTag } },
        })
    })

    authorRepositoryContract('Prisma', async () => {
        await initPrisma()
        registerPrismaModel('book')
        return {
            repo: createPrismaAuthorRepository(),
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
            async link(authorId, title) {
                const book = await prisma.book.create({
                    data: { title, authors: { create: { authorId } } },
                })
                return { id: book.id, title: book.title }
            },
        }
    })
}
