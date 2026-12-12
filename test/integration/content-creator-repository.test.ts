import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma, prisma, registerPrismaModel } from '../../src/db'
import { createPrismaContentCreatorRepository } from '../../src/kinds/content-creators/prisma-repository'
import { contentCreatorRepositoryContract } from '../kinds/content-creators/repository-contract'

// The ContentCreatorRepository contract (#230) against real Postgres, in the
// db-integration job. The database is shared with the seed data, so every row
// this creates carries a per-run tag and is removed afterwards.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('ContentCreatorRepository contract: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    // One prefix per run (for cleanup), one tag per test (for isolation).
    const runTag = `contract-${randomUUID().slice(0, 8)}`
    let testSeq = 0

    afterAll(async () => {
        await initPrisma()
        registerPrismaModel('contentCreator')
        await prisma.contentCreator.deleteMany({
            where: { name: { contains: runTag } },
        })
    })

    contentCreatorRepositoryContract('Prisma', async () => {
        await initPrisma()
        return {
            repo: createPrismaContentCreatorRepository(),
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
        }
    })
}
