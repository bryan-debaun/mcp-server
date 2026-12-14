import request from 'supertest'
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

// Pin the gateway key; see books-routes.test.ts for why.
const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})

afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

const adapter = vi.hoisted(() => ({
    // The real classes' shapes: the route tells failures apart by class.
    SpotifyNotConfiguredError: class extends Error {},
    SpotifyRequestError: class extends Error {
        constructor(
            message: string,
            readonly spotifyStatus: number,
        ) {
            super(message)
        }
    },
    getRecentlyPlayed: vi.fn(),
    getLikedTracks: vi.fn(),
    getPlaylists: vi.fn(),
    setSpotifyRefreshToken: vi.fn(),
    startSpotifyAdapter: vi.fn(),
}))
vi.mock('../../src/adapters/spotify/spotify-adapter', () => adapter)

// The admin route keeps the token in .env.local outside production: never
// let a test write the real one.
const files = vi.hoisted(() => ({
    readFileSync: vi.fn(() => 'OTHER=1\n'),
    writeFileSync: vi.fn(),
}))
vi.mock('node:fs', async (original) => {
    const real: any = await original()
    return { ...real, default: { ...real.default, ...files }, ...files }
})

// The production wiring below needs use cases that don't touch a database.
vi.mock('../../src/composition', async (original) =>
    (await import('../support/in-memory-composition')).withInMemoryRepositories(
        original,
    ),
)

import express from 'express'
import { config } from '../../src/config'
import { setPlayback } from '../../src/http/playback-store'
import { createHttpApp, registerDbDependentRoutes } from '../../src/http/server'

// The Spotify routes (#219), Zod-first: what the hand-written handlers did,
// under the contract the TSOA controllers published.
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp()
})

beforeEach(() => {
    vi.clearAllMocks()
    adapter.startSpotifyAdapter.mockResolvedValue(undefined)
})

const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const seed = (body: object) =>
    request(app)
        .post('/api/admin/spotify/oauth-callback')
        .set('X-Mcp-Api-Key', gatewayKey.value)
        .send(body)

describe('Spotify routes (#219)', () => {
    it('GET /api/spotify/now-playing sends the playback state', async () => {
        setPlayback({
            is_playing: true,
            progress_ms: 1200,
            track: {
                id: 't1',
                title: 'Song',
                artists: ['Artist'],
                album: null,
                duration_ms: 200000,
            },
        })
        const res = await read('/api/spotify/now-playing')
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({
            source: 'spotify',
            is_playing: true,
            track: { id: 't1', title: 'Song' },
        })
    })

    it("sends Spotify's whole page of liked tracks, paging 20 from 0 by default", async () => {
        const page = {
            href: 'https://api.spotify.com/v1/me/tracks',
            items: [
                {
                    added_at: '2026-01-01T00:00:00Z',
                    track: {
                        id: 'x',
                        name: 'Song',
                        artists: [{ name: 'A' }],
                        album: { name: 'Album' },
                        duration_ms: 1,
                    },
                },
            ],
            total: 1,
            limit: 20,
            offset: 0,
        }
        adapter.getLikedTracks.mockResolvedValue(page)
        const res = await read('/api/spotify/liked')
        expect(res.status).toBe(200)
        expect(res.body).toEqual(page)
        expect(adapter.getLikedTracks).toHaveBeenCalledWith(20, 0)

        await read('/api/spotify/liked?limit=5&offset=10')
        expect(adapter.getLikedTracks).toHaveBeenLastCalledWith(5, 10)
    })

    it('GET /api/spotify/playlists pages through the adapter', async () => {
        adapter.getPlaylists.mockResolvedValue({
            items: [{ id: 'p', name: 'Mix', tracks: { total: 3 } }],
            total: 1,
            limit: 2,
            offset: 0,
        })
        const res = await read('/api/spotify/playlists?limit=2')
        expect(res.status).toBe(200)
        expect(res.body.items[0].name).toBe('Mix')
        expect(adapter.getPlaylists).toHaveBeenCalledWith(2, 0)
    })

    it("answers 502 when Spotify fails, without passing on Spotify's body", async () => {
        const failure = new adapter.SpotifyRequestError(
            'Spotify token refresh failed: 400 {"error":"invalid_grant"}',
            400,
        )
        adapter.getLikedTracks.mockRejectedValue(failure)
        adapter.getPlaylists.mockRejectedValue(failure)

        for (const path of ['/api/spotify/liked', '/api/spotify/playlists']) {
            const res = await read(path)
            expect(res.status).toBe(502)
            expect(res.body).toEqual({ error: 'Spotify failed (400)' })
        }
    })

    it('answers 503 for liked tracks when Spotify is not configured', async () => {
        adapter.getLikedTracks.mockRejectedValue(
            new adapter.SpotifyNotConfiguredError('no creds'),
        )
        expect((await read('/api/spotify/liked')).status).toBe(503)
    })

    it('keeps an error of its own a 500', async () => {
        adapter.getLikedTracks.mockRejectedValue(new Error('bug'))
        expect((await read('/api/spotify/liked')).status).toBe(500)
    })

    it('GET /api/spotify/recent sends the recent listens, 5 by default', async () => {
        const items = [
            {
                id: '67Hna13dNDkZvBpTXRIaOJ',
                title: 'Teardrop',
                artists: ['Massive Attack'],
                album: 'Mezzanine',
                albumId: '49MNmJhZQewjt06rpwp6QR',
                playedAt: '2026-12-13T11:42:00.000Z',
            },
        ]
        adapter.getRecentlyPlayed.mockResolvedValue(items)

        const res = await read('/api/spotify/recent')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ items })
        expect(adapter.getRecentlyPlayed).toHaveBeenCalledWith(5)

        await read('/api/spotify/recent?limit=50')
        expect(adapter.getRecentlyPlayed).toHaveBeenLastCalledWith(50)
    })

    it.each(['0', '51', '2.5', 'many'])('refuses limit=%s', async (limit) => {
        const res = await read(`/api/spotify/recent?limit=${limit}`)
        expect(res.status).toBe(400)
        expect(adapter.getRecentlyPlayed).not.toHaveBeenCalled()
    })

    it('answers 503 when Spotify is not configured', async () => {
        adapter.getRecentlyPlayed.mockRejectedValue(
            new adapter.SpotifyNotConfiguredError('no creds'),
        )
        const res = await read('/api/spotify/recent')
        expect(res.status).toBe(503)
        expect(res.body).toEqual({ error: 'Spotify not configured' })
    })

    it("answers 502 when Spotify fails, without passing on Spotify's body", async () => {
        adapter.getRecentlyPlayed.mockRejectedValue(
            new adapter.SpotifyRequestError('refresh failed: 400 secret', 400),
        )
        const res = await read('/api/spotify/recent')
        expect(res.status).toBe(502)
        expect(res.body).toEqual({ error: 'Spotify failed (400)' })
    })

    it('answers 502 when Spotify cannot be reached', async () => {
        adapter.getRecentlyPlayed.mockRejectedValue(
            new TypeError('fetch failed'),
        )
        expect((await read('/api/spotify/recent')).status).toBe(502)
    })

    it('needs the gateway key', async () => {
        expect(
            (await request(app).get('/api/spotify/now-playing')).status,
        ).toBe(401)
    })
})

describe('POST /api/admin/spotify/oauth-callback (#219)', () => {
    it('refuses a request with neither a code nor a refresh token', async () => {
        const res = await seed({})
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/code.*refreshToken/)
        expect(adapter.setSpotifyRefreshToken).not.toHaveBeenCalled()
    })

    it('refuses unknown fields', async () => {
        expect((await seed({ refreshToken: 'r', extra: 1 })).status).toBe(400)
    })

    it('seeds a refresh token, keeps it in .env.local outside production, and starts the adapter', async () => {
        const res = await seed({ refreshToken: 'r-123' })
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ success: true, persistedToEnvFile: true })
        expect(adapter.setSpotifyRefreshToken).toHaveBeenCalledWith('r-123')
        expect(files.writeFileSync).toHaveBeenCalledWith(
            expect.stringMatching(/\.env\.local$/),
            'OTHER=1\nSPOTIFY_REFRESH_TOKEN=r-123\n',
            { encoding: 'utf8' },
        )
        expect(adapter.startSpotifyAdapter).toHaveBeenCalled()
    })

    it('still succeeds when the adapter fails to start', async () => {
        adapter.startSpotifyAdapter.mockRejectedValue(new Error('no creds'))
        expect((await seed({ refreshToken: 'r' })).body.success).toBe(true)
    })

    // The route publishes no security of its own (as the TSOA controller
    // did): in production it sits behind the gateway middleware that
    // `registerDbDependentRoutes` installs ahead of every route.
    it('sits behind the gateway key in the production wiring', async () => {
        const previous = config.security.mcpApiKey
        config.security.mcpApiKey = gatewayKey.value
        try {
            const gated = express()
            gated.use(express.json())
            await registerDbDependentRoutes(gated)
            const res = await request(gated)
                .post('/api/admin/spotify/oauth-callback')
                .send({ refreshToken: 'r' })
            expect(res.status).toBe(401)
            expect(adapter.setSpotifyRefreshToken).not.toHaveBeenCalled()
        } finally {
            config.security.mcpApiKey = previous
        }
    })
})
