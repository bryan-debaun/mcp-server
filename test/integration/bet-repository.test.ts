import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { createPrismaBetRepository } from '../../src/betting/prisma-repository'
import { initPrisma, prisma } from '../../src/db'
import { betRepositoryContract } from '../betting/bet-repository-contract'

// Bets against real Postgres (#242), in the db-integration job. Each test's
// bets share a sport no other row has, and the run removes them after.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('BetRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const runTag = `bets-${randomUUID().slice(0, 8)}`
    let seq = 0

    beforeAll(() => initPrisma())
    afterAll(async () => {
        await prisma.bet.deleteMany({
            where: { sport: { startsWith: runTag } },
        })
    })

    betRepositoryContract('Prisma', async () => ({
        repo: createPrismaBetRepository(),
        sport: `${runTag}-${++seq}`,
        missingId: 2_000_000_000,
    }))
}
