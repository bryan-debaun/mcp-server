// A résumé download request and its rules (#139, #145, #243): a signed-in
// user asks for the contact-bearing résumé, an admin approves or denies, and
// an approval opens a download window with a download cap.
//
// Every rule takes `now`, so none needs a database or a real clock to test.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import {
    ExpiredError,
    InvalidStateError,
    QuotaExceededError,
} from '../../domain/errors'

export const DOWNLOAD_REQUEST_STATUSES = [
    'pending',
    'approved',
    'denied',
    'fulfilled',
    'expired',
] as const
export type DownloadRequestStatus = (typeof DOWNLOAD_REQUEST_STATUSES)[number]

/** Requests one user may make within the trailing window. */
export const QUOTA_MAX = 3
/** The trailing window, in days, the quota is counted over. */
export const QUOTA_WINDOW_DAYS = 30
/** Hours an approval stays downloadable. */
export const APPROVAL_WINDOW_HOURS = 72
/** Downloads one approval allows; the last one fulfils the request (#145). */
export const MAX_DOWNLOADS = 3

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** The entity name a missing request is reported as. */
export const DOWNLOAD_REQUEST = 'Resume download request'

export interface DownloadRequest {
    id: string
    userId: string
    userEmail: string
    reason: string | null
    status: DownloadRequestStatus
    adminNote: string | null
    downloadCount: number
    createdAt: Date
    approvedAt: Date | null
    expiresAt: Date | null
}

/** A new request, ready to store. */
export type DownloadRequestDraft = Pick<
    DownloadRequest,
    'userId' | 'userEmail' | 'reason' | 'status'
>

/** The fields a decision changes. */
export type DownloadRequestPatch = Partial<
    Pick<DownloadRequest, 'status' | 'adminNote' | 'approvedAt' | 'expiresAt'>
>

/** Where the quota's trailing window starts. */
export function quotaWindowStart(now: Date): Date {
    return new Date(now.getTime() - QUOTA_WINDOW_DAYS * DAY)
}

/**
 * A new pending request, if the user has quota left. `recent` is how many
 * requests they made since `quotaWindowStart(now)`.
 */
export function newRequest(
    input: { userId: string; userEmail: string; reason?: string },
    recent: number,
): DownloadRequestDraft {
    if (recent >= QUOTA_MAX) {
        throw new QuotaExceededError(
            `Quota exceeded: at most ${QUOTA_MAX} résumé-download requests per ${QUOTA_WINDOW_DAYS} days`,
        )
    }
    return {
        userId: input.userId,
        userEmail: input.userEmail,
        reason: input.reason ?? null,
        status: 'pending',
    }
}

function requirePending(request: DownloadRequest, action: string): void {
    if (request.status !== 'pending') {
        throw new InvalidStateError(
            `Cannot ${action} a request that is ${request.status}`,
        )
    }
}

/** Approve a pending request: its download window opens now. */
export function approve(
    request: DownloadRequest,
    now: Date,
    adminNote?: string,
): DownloadRequestPatch {
    requirePending(request, 'approve')
    return {
        status: 'approved',
        approvedAt: now,
        expiresAt: new Date(now.getTime() + APPROVAL_WINDOW_HOURS * HOUR),
        ...(adminNote !== undefined && { adminNote }),
    }
}

/** Deny a pending request. */
export function deny(
    request: DownloadRequest,
    adminNote?: string,
): DownloadRequestPatch {
    requirePending(request, 'deny')
    return {
        status: 'denied',
        ...(adminNote !== undefined && { adminNote }),
    }
}

/**
 * Whether an approval's window has closed. Expiry is lazy: nothing writes
 * `expired`, so the stored status stays `approved` and reads derive it.
 */
export function isExpired(request: DownloadRequest, now: Date): boolean {
    if (request.status !== 'approved' || !request.expiresAt) return false
    return request.expiresAt.getTime() < now.getTime()
}

/** The status to show: `expired` for an approval whose window has closed. */
export function effectiveStatus(
    request: DownloadRequest,
    now: Date,
): DownloadRequestStatus {
    return isExpired(request, now) ? 'expired' : request.status
}

/**
 * Whether a download may be recorded now: approved, inside the window, and
 * under the cap. The repository applies this same guard atomically.
 */
export function canDownload(request: DownloadRequest, now: Date): boolean {
    return (
        request.status === 'approved' &&
        request.expiresAt !== null &&
        request.expiresAt.getTime() > now.getTime() &&
        request.downloadCount < MAX_DOWNLOADS
    )
}

/** Why a download was refused, for a request `canDownload` turned down. */
export function downloadRefusal(request: DownloadRequest, now: Date): Error {
    if (
        request.status === 'fulfilled' ||
        request.downloadCount >= MAX_DOWNLOADS
    ) {
        return new InvalidStateError('Download cap reached')
    }
    if (!request.expiresAt || request.expiresAt.getTime() <= now.getTime()) {
        return new ExpiredError('Download window has expired')
    }
    return new InvalidStateError('Request is not approved for download')
}

/**
 * Whether a recorded download used the last one, so the request should now be
 * marked `fulfilled`.
 */
export function reachedCap(request: DownloadRequest): boolean {
    return (
        request.downloadCount >= MAX_DOWNLOADS && request.status !== 'fulfilled'
    )
}
