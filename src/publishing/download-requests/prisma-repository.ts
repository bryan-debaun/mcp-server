// The `DownloadRequestRepository` over Postgres (#243).

import type { Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import {
    DOWNLOAD_REQUEST,
    type DownloadRequest,
    type DownloadRequestDraft,
    type DownloadRequestPatch,
} from '../../domain/publishing/download-request'
import type {
    DownloadRequestFilter,
    DownloadRequestRepository,
} from '../../domain/publishing/download-request-repository'
import {
    type PrismaClientSource,
    prismaRunner,
    sharedPrismaClient,
} from '../../kinds/prisma-support'

export function createPrismaDownloadRequestRepository(
    client: PrismaClientSource = sharedPrismaClient,
): DownloadRequestRepository {
    const run = prismaRunner(client, {
        entity: DOWNLOAD_REQUEST,
        // The table has no unique columns besides the id.
        conflict: 'Resume download request already exists',
    })

    return {
        list: (filter: DownloadRequestFilter, page: Page) =>
            run(
                async (db): Promise<DownloadRequest[]> =>
                    db.resumeDownloadRequest.findMany({
                        where: filter,
                        orderBy: { createdAt: 'desc' },
                        take: page.limit,
                        skip: page.offset,
                    }),
            ),

        get: (id: string) =>
            run(async (db): Promise<DownloadRequest> => {
                const row = await db.resumeDownloadRequest.findUnique({
                    where: { id },
                })
                if (!row) throw new NotFoundError(DOWNLOAD_REQUEST, id)
                return row
            }),

        countSince: (userId: string, since: Date) =>
            run(
                async (db): Promise<number> =>
                    db.resumeDownloadRequest.count({
                        where: { userId, createdAt: { gte: since } },
                    }),
            ),

        create: (draft: DownloadRequestDraft) =>
            run(
                async (db): Promise<DownloadRequest> =>
                    db.resumeDownloadRequest.create({ data: draft }),
            ),

        update: (id: string, patch: DownloadRequestPatch) =>
            run(
                async (db): Promise<DownloadRequest> =>
                    db.resumeDownloadRequest.update({
                        where: { id },
                        data: patch,
                    }),
                id,
            ),

        recordDownload: (id: string, now: Date, cap: number) =>
            run(async (db): Promise<DownloadRequest | null> => {
                // One conditional UPDATE: only a row that passes the guard is
                // incremented, so concurrent downloads can't pass the cap.
                const { count } = await db.resumeDownloadRequest.updateMany({
                    where: {
                        id,
                        status: 'approved',
                        expiresAt: { gt: now },
                        downloadCount: { lt: cap },
                    },
                    data: { downloadCount: { increment: 1 } },
                })
                if (count === 0) return null
                return db.resumeDownloadRequest.findUnique({ where: { id } })
            }),
    }
}
