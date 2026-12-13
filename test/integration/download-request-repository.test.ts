import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import { createPrismaDownloadRequestRepository } from '../../src/publishing/download-requests/prisma-repository'
import { downloadRequestRepositoryContract } from '../publishing/download-requests/download-request-repository-contract'

// Résumé download requests against real Postgres (#243), in the
// db-integration job: above all, that racing downloads can't pass the cap.
// Each test's requests share a user id no other row has, and the run removes
// them after.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('DownloadRequestRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const runTag = `rdr-${randomUUID().slice(0, 8)}`
    let seq = 0

    beforeAll(() => initPrisma())
    afterAll(async () => {
        await prisma.resumeDownloadRequest.deleteMany({
            where: { userId: { startsWith: runTag } },
        })
    })

    downloadRequestRepositoryContract('Prisma', async () => ({
        repo: createPrismaDownloadRequestRepository(),
        userId: `${runTag}-${++seq}`,
    }))
}
