import { describe, expect, it } from 'vitest'
import {
    createTtlCache,
    createUpstream,
    UpstreamStatusError,
} from '../../src/catalog-lookup/upstream'
import { NotFoundError, SourceUnavailableError } from '../../src/domain/errors'
import { replayFetch } from '../support/catalog-fixtures'

const upstreamOver = (fetch: typeof globalThis.fetch, minGapMs = 0) => {
    const slept: number[] = []
    const upstream = createUpstream({
        name: 'Test',
        fetch,
        minGapMs,
        userAgent: 'test-agent',
        sleep: async (ms) => {
            slept.push(ms)
        },
    })
    return { upstream, slept }
}

describe('createUpstream (#285)', () => {
    it('sends the User-Agent and Accept, and returns the JSON', async () => {
        const { fetch, calls } = replayFetch([['/ok', { hello: 'world' }]])
        const { upstream } = upstreamOver(fetch)
        await expect(upstream.json('https://x/ok')).resolves.toEqual({
            hello: 'world',
        })
        const headers = calls[0].init.headers as Record<string, string>
        expect(headers['User-Agent']).toBe('test-agent')
        expect(headers.Accept).toBe('application/json')
    })

    it('a 404 is NotFoundError for the entity and id asked for', async () => {
        const { fetch } = replayFetch([['/gone', { status: 404 }]])
        const { upstream } = upstreamOver(fetch)
        const err = await upstream
            .json('https://x/gone', undefined, { entity: 'Movie', id: '7' })
            .catch((e) => e)
        expect(err).toBeInstanceOf(NotFoundError)
        expect(err).toMatchObject({ entity: 'Movie', id: '7' })
    })

    it('any other status is unavailable, with the status kept', async () => {
        const { fetch } = replayFetch([['/down', { status: 502 }]])
        const { upstream } = upstreamOver(fetch)
        const err = (await upstream
            .json('https://x/down')
            .catch((e) => e)) as UpstreamStatusError
        expect(err).toBeInstanceOf(SourceUnavailableError)
        expect(err).toBeInstanceOf(UpstreamStatusError)
        expect(err.status).toBe(502)
        expect(err.message).toBe('Test is unavailable')
    })

    it('retries a dropped connection once', async () => {
        let attempts = 0
        const { fetch } = replayFetch([
            [
                '/flaky',
                () =>
                    ++attempts === 1
                        ? new TypeError('fetch failed')
                        : { ok: true },
            ],
        ])
        const { upstream } = upstreamOver(fetch)
        await expect(upstream.json('https://x/flaky')).resolves.toEqual({
            ok: true,
        })
        expect(attempts).toBe(2)
    })

    it('gives up after the second dropped connection', async () => {
        const { fetch, calls } = replayFetch([
            ['/dead', new TypeError('fetch failed')],
        ])
        const { upstream } = upstreamOver(fetch)
        await expect(upstream.json('https://x/dead')).rejects.toThrow(
            SourceUnavailableError,
        )
        expect(calls).toHaveLength(2)
    })

    it('does not retry an answer, even a failed one', async () => {
        const { fetch, calls } = replayFetch([['/down', { status: 500 }]])
        const { upstream } = upstreamOver(fetch)
        await upstream.json('https://x/down').catch(() => undefined)
        expect(calls).toHaveLength(1)
    })

    it('spaces requests to one source minGapMs apart', async () => {
        const { fetch } = replayFetch([['/', {}]])
        const { upstream, slept } = upstreamOver(fetch, 1000)
        await Promise.all([
            upstream.json('https://x/1'),
            upstream.json('https://x/2'),
        ])
        expect(slept).toHaveLength(1)
        expect(slept[0]).toBeGreaterThan(900)
    })

    it('asks a busy source again, when told to, after a pause', async () => {
        let attempts = 0
        const { fetch } = replayFetch([
            ['/busy', () => (++attempts < 3 ? { status: 503 } : { ok: true })],
        ])
        const slept: number[] = []
        const upstream = createUpstream({
            name: 'MusicBrainz',
            fetch,
            userAgent: 'test',
            busyRetries: 2,
            busyRetryDelayMs: 1500,
            sleep: async (ms) => {
                slept.push(ms)
            },
        })
        await expect(upstream.json('https://x/busy')).resolves.toEqual({
            ok: true,
        })
        expect(attempts).toBe(3)
        expect(slept).toEqual([1500, 1500])
    })

    it('stays unavailable when the source is still busy', async () => {
        const { fetch, calls } = replayFetch([['/busy', { status: 503 }]])
        const upstream = createUpstream({
            name: 'MusicBrainz',
            fetch,
            userAgent: 'test',
            busyRetries: 2,
            sleep: async () => undefined,
        })
        await expect(upstream.json('https://x/busy')).rejects.toThrow(
            'MusicBrainz is unavailable',
        )
        expect(calls).toHaveLength(3)
    })

    it('exists answers whether a HEAD is 2xx, never throwing', async () => {
        const { fetch } = replayFetch([
            ['/there', {}],
            ['/missing', { status: 404 }],
            ['/broken', new TypeError('fetch failed')],
        ])
        const { upstream } = upstreamOver(fetch)
        await expect(upstream.exists('https://x/there')).resolves.toBe(true)
        await expect(upstream.exists('https://x/missing')).resolves.toBe(false)
        await expect(upstream.exists('https://x/broken')).resolves.toBe(false)
    })
})

describe('createTtlCache (#285)', () => {
    it('loads once while fresh, again once expired', async () => {
        let now = 0
        let loads = 0
        const cache = createTtlCache<number>(1000, 10, () => now)
        const load = async () => ++loads
        expect(await cache.get('a', load)).toBe(1)
        expect(await cache.get('a', load)).toBe(1)
        now = 1001
        expect(await cache.get('a', load)).toBe(2)
    })

    it('does not keep a failure', async () => {
        const cache = createTtlCache<number>(1000)
        await expect(
            cache.get('a', async () => {
                throw new Error('down')
            }),
        ).rejects.toThrow('down')
        expect(await cache.get('a', async () => 5)).toBe(5)
    })

    it('drops the oldest entry past its size', async () => {
        let loads = 0
        const cache = createTtlCache<number>(60_000, 2)
        const load = async () => ++loads
        await cache.get('a', load)
        await cache.get('b', load)
        await cache.get('c', load)
        expect(await cache.get('a', load)).toBe(4)
    })
})
