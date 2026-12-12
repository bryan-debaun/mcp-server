import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma, prisma, registerPrismaModel } from '../../src/db'
import { createPrismaVideoGameRepository } from '../../src/kinds/videogames/prisma-repository'
import { videoGameRepositoryContract } from '../kinds/videogames/repository-contract'

// The VideoGameRepository contract (#230) against real Postgres, in the
// db-integration job. The database is shared with the seed data, so every row
// this creates carries a per-run tag and is removed afterwards.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('VideoGameRepository contract: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    // One prefix per run (for cleanup), one tag per test (for isolation).
    const runTag = `contract-${randomUUID().slice(0, 8)}`
    let testSeq = 0

    afterAll(async () => {
        await initPrisma()
        registerPrismaModel('videoGame')
        await prisma.videoGame.deleteMany({
            where: { title: { contains: runTag } },
        })
    })

    videoGameRepositoryContract('Prisma', async () => {
        await initPrisma()
        return {
            repo: createPrismaVideoGameRepository(),
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
        }
    })
}
