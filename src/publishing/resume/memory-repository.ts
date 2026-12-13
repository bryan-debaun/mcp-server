// An in-memory `ResumeRepository`, for tests that need no database. It holds
// to the same contract as the Prisma adapter (test/publishing/resume/ runs
// both).

import type { Clock } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import {
    RESUME,
    type Resume,
    type ResumeDocument,
} from '../../domain/publishing/resume'
import type { ResumeRepository } from '../../domain/publishing/resume-repository'

const copy = (resume: Resume): Resume => ({
    document: structuredClone(resume.document),
    updatedAt: resume.updatedAt,
})

export function createMemoryResumeRepository(
    clock: Clock = () => new Date(),
): ResumeRepository {
    let stored: Resume | undefined

    return {
        async get() {
            if (!stored) throw new NotFoundError(RESUME, 1)
            return copy(stored)
        },

        async replace(document: ResumeDocument) {
            stored = { document: structuredClone(document), updatedAt: clock() }
            return copy(stored)
        },
    }
}
