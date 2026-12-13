import { beforeEach, describe, expect, it } from 'vitest'
import { NotFoundError } from '../../../src/domain/errors'
import type { ResumeDocument } from '../../../src/domain/publishing/resume'
import type { ResumeRepository } from '../../../src/domain/publishing/resume-repository'

/**
 * What every `ResumeRepository` must do (#243). The unit suite runs it
 * against the in-memory adapter; the db-integration job against Postgres.
 */
export interface ResumeContractFixture {
    repo: ResumeRepository
    /** Whether a résumé is already stored (a shared database may hold one). */
    empty: boolean
}

const document = (name: string): ResumeDocument => ({
    basics: {
        name,
        privateContact: { email: 'x@example.test', phone: '555' },
        custom: { kept: true },
    },
    work: [{ name: 'Acme' }],
    meta: { theme: 'even' },
})

export function resumeRepositoryContract(
    name: string,
    setUp: () => Promise<ResumeContractFixture>,
): void {
    describe(`${name}: ResumeRepository contract`, () => {
        let f: ResumeContractFixture

        beforeEach(async () => {
            f = await setUp()
        })

        it('reports a résumé never stored as not found', async (ctx) => {
            if (!f.empty) ctx.skip()
            const missing = f.repo.get()
            await expect(missing).rejects.toBeInstanceOf(NotFoundError)
            await expect(missing).rejects.toThrow('Résumé not found')
        })

        it('stores the whole document, unknown fields and private contact included', async () => {
            const stored = await f.repo.replace(document('First'))
            expect(stored.document).toEqual(document('First'))
            expect(stored.updatedAt).toBeInstanceOf(Date)
            expect(await f.repo.get()).toEqual(stored)
        })

        it('replaces the document rather than merging into it', async () => {
            await f.repo.replace(document('First'))
            const replaced = await f.repo.replace({
                basics: { name: 'Second' },
            })
            expect(replaced.document).toEqual({ basics: { name: 'Second' } })
            expect((await f.repo.get()).document).toEqual({
                basics: { name: 'Second' },
            })
        })
    })
}
