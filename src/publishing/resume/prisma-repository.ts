// The `ResumeRepository` over Postgres (#243): the singleton row, id 1.

import { NotFoundError } from '../../domain/errors'
import {
    RESUME,
    type Resume,
    type ResumeDocument,
} from '../../domain/publishing/resume'
import type { ResumeRepository } from '../../domain/publishing/resume-repository'
import {
    type PrismaClientSource,
    prismaRunner,
    sharedPrismaClient,
} from '../../kinds/prisma-support'

/** The résumé is one row at a fixed id. */
export const RESUME_ID = 1

const toResume = (row: any): Resume => ({
    document: row.document,
    updatedAt: row.updatedAt,
})

export function createPrismaResumeRepository(
    client: PrismaClientSource = sharedPrismaClient,
): ResumeRepository {
    const run = prismaRunner(client, {
        entity: RESUME,
        conflict: 'Résumé already exists',
    })

    return {
        get: () =>
            run(async (db) => {
                const row = await db.resume.findUnique({
                    where: { id: RESUME_ID },
                })
                if (!row) throw new NotFoundError(RESUME, RESUME_ID)
                return toResume(row)
            }),

        replace: (document: ResumeDocument) =>
            run(async (db) =>
                toResume(
                    await db.resume.upsert({
                        where: { id: RESUME_ID },
                        update: { document },
                        create: { id: RESUME_ID, document },
                    }),
                ),
            ),
    }
}
