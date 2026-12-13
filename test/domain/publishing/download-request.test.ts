import { describe, expect, it } from 'vitest'
import {
    ExpiredError,
    InvalidStateError,
    QuotaExceededError,
} from '../../../src/domain/errors'
import {
    approve,
    canDownload,
    type DownloadRequest,
    deny,
    downloadRefusal,
    effectiveStatus,
    isExpired,
    newRequest,
    quotaWindowStart,
    reachedCap,
} from '../../../src/domain/publishing/download-request'

// The résumé download-request rules (#139, #145, #243), at their boundaries
// and with no database: the quota (3 per 30 days), the 72-hour window, the
// 3-download cap and lazy expiry.
const NOW = new Date('2026-12-12T20:00:00.000Z')
const HOUR = 60 * 60 * 1000
const at = (ms: number) => new Date(NOW.getTime() + ms)

const request = (fields: Partial<DownloadRequest> = {}): DownloadRequest => ({
    id: 'r1',
    userId: 'u1',
    userEmail: 'u1@example.test',
    reason: null,
    status: 'pending',
    adminNote: null,
    downloadCount: 0,
    createdAt: NOW,
    approvedAt: null,
    expiresAt: null,
    ...fields,
})

const approved = (fields: Partial<DownloadRequest> = {}) =>
    request({
        status: 'approved',
        approvedAt: NOW,
        expiresAt: at(72 * HOUR),
        ...fields,
    })

describe('the quota: 3 requests per trailing 30 days', () => {
    const input = { userId: 'u1', userEmail: 'u1@example.test' }

    it('counts from exactly 30 days back', () => {
        expect(quotaWindowStart(NOW)).toEqual(
            new Date('2026-11-12T20:00:00.000Z'),
        )
    })

    it('allows the third request and refuses the fourth', () => {
        expect(newRequest(input, 2)).toEqual({
            ...input,
            reason: null,
            status: 'pending',
        })
        expect(() => newRequest(input, 3)).toThrow(QuotaExceededError)
        expect(() => newRequest(input, 3)).toThrow(
            'Quota exceeded: at most 3 résumé-download requests per 30 days',
        )
    })

    it('keeps the reason', () => {
        expect(newRequest({ ...input, reason: 'hiring' }, 0).reason).toBe(
            'hiring',
        )
    })
})

describe('approving and denying', () => {
    it('approval opens a window of exactly 72 hours', () => {
        expect(approve(request(), NOW, 'ok')).toEqual({
            status: 'approved',
            approvedAt: NOW,
            expiresAt: new Date('2026-12-15T20:00:00.000Z'),
            adminNote: 'ok',
        })
    })

    it('leaves the admin note alone when none is given', () => {
        expect(approve(request(), NOW)).not.toHaveProperty('adminNote')
        expect(deny(request())).toEqual({ status: 'denied' })
    })

    it('decides only a pending request', () => {
        for (const status of ['approved', 'denied', 'fulfilled'] as const) {
            expect(() => approve(request({ status }), NOW)).toThrow(
                InvalidStateError,
            )
            expect(() => deny(request({ status }))).toThrow(
                `Cannot deny a request that is ${status}`,
            )
        }
    })
})

describe('lazy expiry', () => {
    it('an approval reads expired only after its window has passed', () => {
        const r = approved()
        expect(isExpired(r, at(72 * HOUR))).toBe(false)
        expect(isExpired(r, at(72 * HOUR + 1))).toBe(true)
        expect(effectiveStatus(r, at(72 * HOUR + 1))).toBe('expired')
        expect(effectiveStatus(r, NOW)).toBe('approved')
    })

    it('only an approval expires', () => {
        const late = at(100 * HOUR)
        expect(effectiveStatus(request(), late)).toBe('pending')
        expect(
            effectiveStatus(
                approved({ status: 'fulfilled', downloadCount: 3 }),
                late,
            ),
        ).toBe('fulfilled')
    })
})

describe('the download cap: 3 per approval', () => {
    it('allows the third download and refuses a fourth', () => {
        expect(canDownload(approved({ downloadCount: 2 }), NOW)).toBe(true)
        const atCap = approved({ downloadCount: 3 })
        expect(canDownload(atCap, NOW)).toBe(false)
        expect(downloadRefusal(atCap, NOW)).toEqual(
            new InvalidStateError('Download cap reached'),
        )
    })

    it('the download that reaches the cap fulfils the request, once', () => {
        expect(reachedCap(approved({ downloadCount: 2 }))).toBe(false)
        expect(reachedCap(approved({ downloadCount: 3 }))).toBe(true)
        expect(
            reachedCap(approved({ status: 'fulfilled', downloadCount: 3 })),
        ).toBe(false)
    })

    it('a closed window refuses, even at the last instant', () => {
        const r = approved()
        expect(canDownload(r, at(72 * HOUR - 1))).toBe(true)
        expect(canDownload(r, at(72 * HOUR))).toBe(false)
        expect(downloadRefusal(r, at(72 * HOUR))).toBeInstanceOf(ExpiredError)
    })

    it('a request never approved has no window, so it reads as expired (as before)', () => {
        for (const status of ['pending', 'denied'] as const) {
            const r = request({ status })
            expect(canDownload(r, NOW)).toBe(false)
            expect(downloadRefusal(r, NOW)).toEqual(
                new ExpiredError('Download window has expired'),
            )
        }
    })

    it('an open window on a request no longer approved is "not approved"', () => {
        const r = approved({ status: 'denied' })
        expect(downloadRefusal(r, NOW)).toEqual(
            new InvalidStateError('Request is not approved for download'),
        )
    })

    it('a fulfilled request reports the cap', () => {
        expect(downloadRefusal(approved({ status: 'fulfilled' }), NOW)).toEqual(
            new InvalidStateError('Download cap reached'),
        )
    })
})
