import { afterAll, beforeAll, describe, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import {
    createPrismaResumeRepository,
    RESUME_ID,
} from '../../src/publishing/resume/prisma-repository'
import { resumeRepositoryContract } from '../publishing/resume/resume-repository-contract'

// The résumé against real Postgres (#243), in the db-integration job. The
// résumé is one row, so the run keeps whatever row was there and puts it
// back after.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('ResumeRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    let original: { document: any } | null = null

    beforeAll(async () => {
        await initPrisma()
        original = await prisma.resume.findUnique({ where: { id: RESUME_ID } })
    })
    afterAll(async () => {
        if (original) {
            await prisma.resume.update({
                where: { id: RESUME_ID },
                data: { document: original.document },
            })
        } else {
            await prisma.resume.deleteMany({ where: { id: RESUME_ID } })
        }
    })

    resumeRepositoryContract('Prisma', async () => ({
        repo: createPrismaResumeRepository(),
        empty: (await prisma.resume.count()) === 0,
    }))
}
