// The port the download-request use cases store requests through (#243,
// ADR 0011). Prisma and in-memory adapters implement it;
// `test/publishing/download-requests/` holds both to one contract.
//
// Implementations throw domain errors: `NotFoundError(DOWNLOAD_REQUEST, id)`
// from get and update when no request has the id; `UnavailableError` when
// the store can't be reached.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import type { Page } from '../../domain/catalog-repository'
import type {
    DownloadRequest,
    DownloadRequestDraft,
    DownloadRequestPatch,
    DownloadRequestStatus,
} from './download-request'

export interface DownloadRequestFilter {
    /** The stored status. Unset: any. */
    status?: DownloadRequestStatus
    userId?: string
}

export interface DownloadRequestRepository {
    /** Newest first. */
    list(filter: DownloadRequestFilter, page: Page): Promise<DownloadRequest[]>
    get(id: string): Promise<DownloadRequest>
    /** How many requests the user made at or after `since`. */
    countSince(userId: string, since: Date): Promise<number>
    /** Stores a new request, with no downloads yet. */
    create(draft: DownloadRequestDraft): Promise<DownloadRequest>
    update(id: string, patch: DownloadRequestPatch): Promise<DownloadRequest>
    /**
     * Count one download, atomically, only if `canDownload(request, now)`
     * holds: approved, `expiresAt` after `now`, and under `cap`. Concurrent
     * callers can never push the count past the cap. Returns the request as
     * updated, or null when the guard refused or no request has the id.
     */
    recordDownload(
        id: string,
        now: Date,
        cap: number,
    ): Promise<DownloadRequest | null>
}
