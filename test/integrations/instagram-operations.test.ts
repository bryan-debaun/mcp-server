import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/logger', () => ({
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { SourceUnavailableError } from '../../src/domain/errors'
import type { IgMedia } from '../../src/domain/integrations/instagram'
import {
    type InstagramGraph,
    InstagramTokenRejectedError,
    InstagramUnavailableError,
} from '../../src/integrations/instagram/graph'
import {
    createInstagramOperations,
    PROVIDER,
} from '../../src/integrations/instagram/operations'
import { createMemoryTokenRepository } from '../../src/integrations/token-memory-repository'
import { logger } from '../../src/logger'
import { ME, MEDIA_PAGE } from './fixtures/instagram'

// The Instagram use cases (#286): adopting the configured token, refreshing
// it on reads and on the route, the read cache, and being loud on failure.

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2026-12-14T12:00:00.000Z')
const SETTINGS = { seedToken: 'IGAA-seed', userId: ME.user_id }

let now: Date
let tokens: ReturnType<typeof createMemoryTokenRepository>
let graph: {
    me: ReturnType<typeof vi.fn>
    recentMedia: ReturnType<typeof vi.fn>
    refresh: ReturnType<typeof vi.fn>
}

function ops(settings: typeof SETTINGS | null = SETTINGS) {
    return createInstagramOperations({
        settings,
        tokens,
        graph: graph as unknown as InstagramGraph,
        clock: () => now,
    })
}

const later = (days: number) => {
    now = new Date(now.getTime() + days * DAY)
}

beforeEach(() => {
    now = T0
    tokens = createMemoryTokenRepository()
    let n = 0
    graph = {
        me: vi.fn(async () => ({ userId: ME.user_id, username: ME.username })),
        recentMedia: vi.fn(async () => MEDIA_PAGE.data as IgMedia[]),
        refresh: vi.fn(async () => ({
            accessToken: `IGAA-refreshed-${++n}`,
            expiresInSeconds: 60 * 24 * 60 * 60,
        })),
    }
    vi.mocked(logger.error).mockClear()
})

describe('Instagram, not configured', () => {
    it('answers unavailable, and never calls out', async () => {
        await expect(ops(null).recent(6)).rejects.toThrow(
            'Instagram is not configured',
        )
        await expect(ops(null).refresh()).rejects.toBeInstanceOf(
            SourceUnavailableError,
        )
        expect(graph.me).not.toHaveBeenCalled()
    })
})

describe('the first read', () => {
    it('adopts the configured token once Instagram says it is the right account', async () => {
        const { posts } = await ops().recent(12)

        expect(graph.me).toHaveBeenCalledWith('IGAA-seed')
        expect(await tokens.get(PROVIDER)).toEqual({
            provider: PROVIDER,
            accessToken: 'IGAA-seed',
            seedHash: createHash('sha256').update('IGAA-seed').digest('hex'),
            obtainedAt: T0,
            expiresAt: new Date(T0.getTime() + 60 * DAY),
            refreshedAt: null,
        })
        // Four of five: the carousel of only video has no still image.
        expect(posts.map((p) => p.id)).toEqual([
            '18000000000000001',
            '18000000000000002',
            '18000000000000003',
            '18000000000000004',
        ])
        expect(posts[0]).toMatchObject({
            caption: 'Lily found the one sunny spot',
            alt: 'A dog asleep in a patch of sunlight on a wood floor',
        })
        expect(posts[1].imageUrl).toContain('poster.jpg')
        expect(posts[3].imageUrl).toContain('c1.jpg')
    })

    it('refuses a token from another account, and stores nothing', async () => {
        graph.me.mockResolvedValueOnce({ userId: '999', username: 'someone' })
        await expect(ops().recent(6)).rejects.toThrow(
            'The Instagram token belongs to another account',
        )
        expect(await tokens.get(PROVIDER)).toBeNull()
        expect(logger.error).toHaveBeenCalledWith(
            expect.stringContaining('belongs to another account'),
            { expectedUserId: ME.user_id, tokenUserId: '999' },
        )
    })

    it('gives as many posts as asked, up to twelve', async () => {
        const instagram = ops()
        expect((await instagram.recent(2)).posts).toHaveLength(2)
        expect((await instagram.recent(50)).posts).toHaveLength(4)
        expect(graph.recentMedia).toHaveBeenCalledWith('IGAA-seed', 12)
    })
})

describe('reads', () => {
    it('are served from memory for 15 minutes', async () => {
        const instagram = ops()
        await instagram.recent(6)
        now = new Date(T0.getTime() + 14 * 60 * 1000)
        await instagram.recent(3)
        expect(graph.recentMedia).toHaveBeenCalledTimes(1)
        now = new Date(T0.getTime() + 15 * 60 * 1000)
        await instagram.recent(6)
        expect(graph.recentMedia).toHaveBeenCalledTimes(2)
    })

    it('refresh the token when it is due, and use the new one', async () => {
        await ops().recent(6)
        later(1)
        await ops().recent(6)
        expect(graph.refresh).toHaveBeenCalledWith('IGAA-seed')
        expect(graph.recentMedia).toHaveBeenLastCalledWith(
            'IGAA-refreshed-1',
            12,
        )
        expect(await tokens.get(PROVIDER)).toMatchObject({
            accessToken: 'IGAA-refreshed-1',
            obtainedAt: now,
            refreshedAt: now,
        })
    })

    it('refresh once when several arrive together', async () => {
        await ops().recent(6)
        later(1)
        const instagram = ops()
        await Promise.all([instagram.recent(1), instagram.refresh()])
        expect(graph.refresh).toHaveBeenCalledTimes(1)
    })

    it('keep serving with the old token when a refresh fails, and say so', async () => {
        await ops().recent(6)
        later(1)
        graph.refresh.mockRejectedValueOnce(new InstagramUnavailableError(500))
        const { posts } = await ops().recent(6)
        expect(posts).toHaveLength(4)
        expect(graph.recentMedia).toHaveBeenLastCalledWith('IGAA-seed', 12)
        expect(logger.error).toHaveBeenCalledWith(
            'instagram: token refresh failed',
            expect.any(InstagramUnavailableError),
        )
    })

    it('report a rejected token loudly', async () => {
        graph.recentMedia.mockRejectedValueOnce(
            new InstagramTokenRejectedError(),
        )
        await expect(ops().recent(6)).rejects.toBeInstanceOf(
            InstagramTokenRejectedError,
        )
        expect(logger.error).toHaveBeenCalledWith(
            expect.stringContaining('issue a new one'),
            expect.any(InstagramTokenRejectedError),
        )
    })
})

describe('the refresh route’s use case', () => {
    it('leaves a token that isn’t due', async () => {
        expect(await ops().refresh()).toEqual({
            refreshed: false,
            obtainedAt: T0.toISOString(),
            expiresAt: new Date(T0.getTime() + 60 * DAY).toISOString(),
            daysLeft: 60,
        })
        expect(graph.refresh).not.toHaveBeenCalled()
    })

    it('refreshes a due token, taking its expiry from Instagram', async () => {
        await ops().refresh()
        later(1)
        graph.refresh.mockResolvedValueOnce({
            accessToken: 'IGAA-new',
            expiresInSeconds: 30 * 24 * 60 * 60,
        })
        expect(await ops().refresh()).toMatchObject({
            refreshed: true,
            daysLeft: 30,
        })
    })

    it('fails when the refresh does, so the schedule goes red', async () => {
        await ops().refresh()
        later(8)
        graph.refresh.mockRejectedValueOnce(new InstagramTokenRejectedError())
        await expect(ops().refresh()).rejects.toBeInstanceOf(
            InstagramTokenRejectedError,
        )
    })
})

describe('the token over time', () => {
    it('is replaced when the configured token is re-issued', async () => {
        await ops().recent(6)
        later(1)
        const reissued = { ...SETTINGS, seedToken: 'IGAA-reissued' }
        await ops(reissued).refresh()
        expect(graph.me).toHaveBeenLastCalledWith('IGAA-reissued')
        expect(await tokens.get(PROVIDER)).toMatchObject({
            accessToken: 'IGAA-reissued',
            refreshedAt: null,
        })
    })

    it('raises an error once a day when under a week is left', async () => {
        await ops().refresh()
        later(1)
        graph.refresh.mockResolvedValue({
            accessToken: 'IGAA-short',
            expiresInSeconds: 5 * 24 * 60 * 60,
        })
        const instagram = ops()
        await instagram.refresh()
        await instagram.refresh()
        const soon = vi
            .mocked(logger.error)
            .mock.calls.filter(([m]) => String(m).includes('expires soon'))
        expect(soon).toHaveLength(1)
        expect(soon[0][1]).toMatchObject({ daysLeft: 5 })
    })
})
