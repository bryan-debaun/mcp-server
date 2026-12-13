// An in-memory `DownloadRequestRepository`, for tests that need no database.
// It holds to the same contract as the Prisma adapter
// (test/publishing/download-requests/ runs both).

import type { Clock, Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import {
    canDownload,
    DOWNLOAD_REQUEST,
    type DownloadRequest,
    type DownloadRequestDraft,
    type DownloadRequestPatch,
} from '../../domain/publishing/download-request'
import type {
    DownloadRequestFilter,
    DownloadRequestRepository,
} from '../../domain/publishing/download-request-repository'

function matches(
    request: DownloadRequest,
    filter: DownloadRequestFilter,
): boolean {
    if (filter.status && request.status !== filter.status) return false
    if (filter.userId && request.userId !== filter.userId) return false
    return true
}

const copy = (request: DownloadRequest): DownloadRequest => ({ ...request })

export function createMemoryDownloadRequestRepository(
    clock: Clock = () => new Date(),
): DownloadRequestRepository {
    const rows = new Map<string, DownloadRequest>()
    let nextId = 1
    /** Insertion order breaks ties between requests made at one instant. */
    const order = new Map<string, number>()

    const find = (id: string): DownloadRequest => {
        const row = rows.get(id)
        if (!row) throw new NotFoundError(DOWNLOAD_REQUEST, id)
        return row
    }

    return {
        async list(filter: DownloadRequestFilter, page: Page) {
            return [...rows.values()]
                .filter((request) => matches(request, filter))
                .sort(
                    (a, b) =>
                        b.createdAt.getTime() - a.createdAt.getTime() ||
                        (order.get(b.id) ?? 0) - (order.get(a.id) ?? 0),
                )
                .slice(page.offset, page.offset + page.limit)
                .map(copy)
        },

        get: async (id: string) => copy(find(id)),

        async countSince(userId: string, since: Date) {
            return [...rows.values()].filter(
                (request) =>
                    request.userId === userId &&
                    request.createdAt.getTime() >= since.getTime(),
            ).length
        },

        async create(draft: DownloadRequestDraft) {
            const request: DownloadRequest = {
                ...draft,
                id: `req-${nextId}`,
                adminNote: null,
                downloadCount: 0,
                createdAt: clock(),
                approvedAt: null,
                expiresAt: null,
            }
            order.set(request.id, nextId++)
            rows.set(request.id, request)
            return copy(request)
        },

        async update(id: string, patch: DownloadRequestPatch) {
            const revised = { ...find(id), ...patch }
            rows.set(id, revised)
            return copy(revised)
        },

        async recordDownload(id: string, now: Date, cap: number) {
            const row = rows.get(id)
            if (!row || !canDownload(row, now) || row.downloadCount >= cap) {
                return null
            }
            const revised = { ...row, downloadCount: row.downloadCount + 1 }
            rows.set(id, revised)
            return copy(revised)
        },
    }
}
