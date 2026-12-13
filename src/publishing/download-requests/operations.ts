// The résumé download-request use cases (#139, #145, #243), shared by the MCP
// tools and the REST routes. Time comes from the injected clock; the rules
// from `src/domain/publishing/download-request.ts`.

import type { Clock } from '../../domain/catalog-repository'
import {
    approve,
    type DownloadRequest,
    type DownloadRequestStatus,
    deny,
    downloadRefusal,
    effectiveStatus,
    MAX_DOWNLOADS,
    newRequest,
    quotaWindowStart,
    reachedCap,
} from '../../domain/publishing/download-request'
import type { DownloadRequestRepository } from '../../domain/publishing/download-request-repository'

type Input = Record<string, unknown>

/**
 * A request as the API publishes it: dates as ISO strings, and the status as
 * it stands now (an approval past its window reads `expired`).
 */
export interface DownloadRequestResource {
    id: string
    userId: string
    userEmail: string
    reason: string | null
    status: DownloadRequestStatus
    adminNote: string | null
    downloadCount: number
    createdAt: string
    approvedAt: string | null
    expiresAt: string | null
}

export interface DownloadRequestPage {
    requests: DownloadRequestResource[]
    /** The number of requests on this page, as it has always been. */
    total: number
    limit: number
    offset: number
}

export interface DownloadRequestOperations {
    /** `status` filters on the stored status; `all` or none means any. */
    list(input?: Input): Promise<DownloadRequestPage>
    get(id: string): Promise<DownloadRequestResource>
    /** For `userId`, within their quota. */
    create(input: {
        userId: string
        userEmail: string
        reason?: string
    }): Promise<DownloadRequestResource>
    approve(id: string, adminNote?: string): Promise<DownloadRequestResource>
    deny(id: string, adminNote?: string): Promise<DownloadRequestResource>
    /** Count a download against an approval; the last one fulfils it. */
    recordDownload(id: string): Promise<DownloadRequestResource>
}

const DEFAULT_LIMIT = 50

const iso = (date: Date | null) => date?.toISOString() ?? null

export function createDownloadRequestOperations(
    repository: DownloadRequestRepository,
    clock: Clock,
): DownloadRequestOperations {
    const toResource = (request: DownloadRequest): DownloadRequestResource => ({
        ...request,
        status: effectiveStatus(request, clock()),
        createdAt: request.createdAt.toISOString(),
        approvedAt: iso(request.approvedAt),
        expiresAt: iso(request.expiresAt),
    })

    return {
        async list(input = {}) {
            const limit = (input.limit as number | undefined) ?? DEFAULT_LIMIT
            const offset = (input.offset as number | undefined) ?? 0
            const status = input.status as
                | DownloadRequestStatus
                | 'all'
                | undefined
            const requests = await repository.list(
                {
                    ...(status && status !== 'all' && { status }),
                    ...(input.userId ? { userId: input.userId as string } : {}),
                },
                { limit, offset },
            )
            return {
                requests: requests.map(toResource),
                total: requests.length,
                limit,
                offset,
            }
        },

        get: async (id) => toResource(await repository.get(id)),

        async create(input) {
            const recent = await repository.countSince(
                input.userId,
                quotaWindowStart(clock()),
            )
            return toResource(
                await repository.create(newRequest(input, recent)),
            )
        },

        async approve(id, adminNote) {
            const request = await repository.get(id)
            return toResource(
                await repository.update(
                    id,
                    approve(request, clock(), adminNote),
                ),
            )
        },

        async deny(id, adminNote) {
            const request = await repository.get(id)
            return toResource(
                await repository.update(id, deny(request, adminNote)),
            )
        },

        async recordDownload(id) {
            const now = clock()
            const recorded = await repository.recordDownload(
                id,
                now,
                MAX_DOWNLOADS,
            )
            if (!recorded) {
                // Refused, or no such request (get throws NotFoundError).
                throw downloadRefusal(await repository.get(id), now)
            }
            // The `< cap` guard lets only one download land on the cap, so
            // only one caller marks the request fulfilled.
            return toResource(
                reachedCap(recorded)
                    ? await repository.update(id, { status: 'fulfilled' })
                    : recorded,
            )
        },
    }
}
