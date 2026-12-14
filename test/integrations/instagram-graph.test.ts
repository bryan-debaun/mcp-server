import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/logger', () => ({
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import {
    createInstagramGraph,
    InstagramTokenRejectedError,
    InstagramUnavailableError,
    MEDIA_FIELDS,
} from '../../src/integrations/instagram/graph'
import { logger } from '../../src/logger'
import {
    graphFetch,
    ME,
    MEDIA_PAGE,
    RATE_LIMITED,
    REFRESHED,
    TOKEN_REJECTED,
} from './fixtures/instagram'

// The Graph API client (#286) over fixture responses: nothing calls out.

beforeEach(() => vi.mocked(logger.warn).mockClear())

describe('the Instagram Graph client', () => {
    it('asks who the token belongs to', async () => {
        const { fetch, calls } = graphFetch({ '/v26.0/me': { body: ME } })
        const graph = createInstagramGraph({ fetch })
        expect(await graph.me('tok')).toEqual({
            userId: '17841400000000001',
            username: 'bryandebaun',
        })
        expect(calls[0].searchParams.get('access_token')).toBe('tok')
    })

    it('reads recent media with the fields the posts need', async () => {
        const { fetch, calls } = graphFetch({
            '/v26.0/me/media': { body: MEDIA_PAGE },
        })
        const media = await createInstagramGraph({ fetch }).recentMedia(
            'tok',
            12,
        )
        expect(media).toHaveLength(5)
        expect(calls[0].searchParams.get('fields')).toBe(MEDIA_FIELDS)
        expect(calls[0].searchParams.get('limit')).toBe('12')
    })

    it('refreshes a long-lived token', async () => {
        const { fetch, calls } = graphFetch({
            '/refresh_access_token': { body: REFRESHED },
        })
        expect(await createInstagramGraph({ fetch }).refresh('old')).toEqual({
            accessToken: 'IGAA-refreshed',
            expiresInSeconds: 5183944,
        })
        expect(calls[0].searchParams.get('grant_type')).toBe('ig_refresh_token')
        expect(calls[0].searchParams.get('access_token')).toBe('old')
    })

    it('tells a rejected token (code 190) from other refusals', async () => {
        const rejected = graphFetch({
            '/v26.0/me/media': { status: 400, body: TOKEN_REJECTED },
        })
        await expect(
            createInstagramGraph({ fetch: rejected.fetch }).recentMedia(
                'tok',
                1,
            ),
        ).rejects.toBeInstanceOf(InstagramTokenRejectedError)

        const limited = graphFetch({
            '/v26.0/me/media': { status: 403, body: RATE_LIMITED },
        })
        await expect(
            createInstagramGraph({ fetch: limited.fetch }).recentMedia(
                'tok',
                1,
            ),
        ).rejects.toBeInstanceOf(InstagramUnavailableError)
    })

    it('turns a dropped connection into unavailable', async () => {
        const { fetch } = graphFetch({
            '/v26.0/me': new TypeError('fetch failed'),
        })
        await expect(createInstagramGraph({ fetch }).me('tok')).rejects.toThrow(
            'Instagram is unavailable',
        )
    })

    it('never logs the token', async () => {
        const { fetch } = graphFetch({
            '/v26.0/me/media': { status: 400, body: TOKEN_REJECTED },
        })
        await createInstagramGraph({ fetch })
            .recentMedia('IGAA-secret-token', 1)
            .catch(() => {})
        const logged = JSON.stringify(vi.mocked(logger.warn).mock.calls)
        expect(logged).toContain('190')
        expect(logged).not.toContain('IGAA-secret-token')
    })
})
