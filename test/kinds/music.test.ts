import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Albums and artists served by the factory (#279): the real app, routes,
// tools and rules over the in-memory repositories. No database, no tool
// mocks.

const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})

afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

vi.mock('../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(async () => ({ sub: '3' })),
    resolveAppRole: vi.fn(async () => ({ role: 'admin', isAdmin: true })),
}))

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createServices } from '../../src/composition'
import { createHttpApp } from '../../src/http/server'
import { createMemoryAlbumRepository } from '../../src/kinds/albums/memory-repository'
import { createMemoryArtistRepository } from '../../src/kinds/artists/memory-repository'
import { registerTools } from '../../src/tools/index'

const NOW = new Date('2026-12-14T10:00:00.000Z')
const clock = () => NOW
const ALBUM_ID = '1fhAXPDvXHfjXJsMoWD4Wn'
const ARTIST_ID = '6FXMGgJwohJLUSr5nVlf9X'

const albumRepo = createMemoryAlbumRepository(clock)
const artistRepo = createMemoryArtistRepository(clock)
const services = createServices({
    clock,
    kinds: { album: albumRepo, artist: artistRepo },
})
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp({ services })
})

const admin = { Authorization: 'Bearer t' }
const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const post = (path: string, body: object) =>
    request(app).post(path).set(admin).send(body)
const put = (path: string, body: object) =>
    request(app).put(path).set(admin).send(body)

describe('Music over REST', () => {
    it('creates an artist from a Spotify link and publishes it', async () => {
        const made = await post('/api/artists', {
            name: 'Massive Attack',
            website: 'https://massiveattack.co.uk',
            spotifyId: `https://open.spotify.com/artist/${ARTIST_ID}?si=x`,
        })
        expect(made.status, JSON.stringify(made.body)).toBe(201)
        expect(made.body).toEqual({
            id: expect.any(Number),
            name: 'Massive Attack',
            website: 'https://massiveattack.co.uk',
            spotifyId: ARTIST_ID,
            rating: null,
            review: null,
            ratedAt: null,
            albums: [],
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
        })
        const listed = await read('/api/artists')
        expect(listed.body).toMatchObject({ total: 1, count: 1 })
    })

    it('creates an album crediting its artist, then filters and edits it', async () => {
        // The memory stores are separate: the album's must know the artist.
        const artist = albumRepo.addArtist('Portishead')
        const made = await post('/api/albums', {
            title: 'Dummy',
            spotifyId: `spotify:album:${ALBUM_ID}`,
            coverUrl: 'https://example.com/dummy.jpg',
            releasedAt: '1994-08-22',
            status: 'COMPLETED',
            rating: 10,
            artistIds: [artist],
        })
        expect(made.status, JSON.stringify(made.body)).toBe(201)
        expect(made.body).toEqual({
            id: expect.any(Number),
            title: 'Dummy',
            albumType: 'ALBUM',
            spotifyId: ALBUM_ID,
            coverUrl: 'https://example.com/dummy.jpg',
            releasedAt: '1994-08-22T00:00:00.000Z',
            status: 'COMPLETED',
            rating: 10,
            review: null,
            ratedAt: NOW.toISOString(),
            artists: [{ id: artist, name: 'Portishead' }],
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
        })

        const byArtist = await read(`/api/albums?artistId=${artist}`)
        expect(byArtist.body).toMatchObject({ count: 1 })
        const singles = await read('/api/albums?albumType=SINGLE')
        expect(singles.body).toMatchObject({ count: 0 })

        const edited = await put(`/api/albums/${made.body.id}`, {
            albumType: 'EP',
            coverUrl: null,
        })
        expect(edited.status, JSON.stringify(edited.body)).toBe(200)
        expect(edited.body.albumType).toBe('EP')
        expect(edited.body).not.toHaveProperty('coverUrl')
    })

    it.each([
        [
            'a javascript: cover',
            { title: 'x', coverUrl: 'javascript:alert(1)' },
        ],
        ['a bad Spotify id', { title: 'x', spotifyId: 'not-an-id' }],
        ['an unknown album type', { title: 'x', albumType: 'BOOTLEG' }],
        ['an unknown artist', { title: 'x', artistIds: [999] }],
        ['an empty title', { title: ' ' }],
        ['an unknown field', { title: 'x', isbn: '123' }],
    ])('refuses an album with %s', async (_, body) => {
        const res = await post('/api/albums', body)
        expect(res.status, JSON.stringify(res.body)).toBe(400)
    })

    it('refuses an artist whose website is not an http(s) link', async () => {
        const res = await post('/api/artists', {
            name: 'x',
            website: 'javascript:alert(1)',
        })
        expect(res.status).toBe(400)
    })

    it('refuses a second album with the same Spotify id', async () => {
        const id = '2fhAXPDvXHfjXJsMoWD4Wn'
        expect(
            (await post('/api/albums', { title: 'A', spotifyId: id })).status,
        ).toBe(201)
        const again = await post('/api/albums', { title: 'B', spotifyId: id })
        expect(again.status).toBe(400)
        expect(again.body.message ?? again.body.error).toMatch(/Spotify id/)
    })
})

describe('Music over the MCP tools', () => {
    it('creates an artist and an album crediting them, and lists by artist', async () => {
        const server = new McpServer({ name: 'music-test', version: '0.0.0' })
        registerTools(server, services)
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
        const client = new Client({ name: 'music-test', version: '0.0.0' })
        await Promise.all([
            server.connect(serverSide),
            client.connect(clientSide),
        ])
        const call = async (name: string, args: object) =>
            (await client.callTool({ name, arguments: args as any }))
                .structuredContent as any

        const artist = await call('create-artist', { name: 'Burial' })
        expect(artist).toMatchObject({ name: 'Burial', albums: [] })
        const credited = albumRepo.addArtist('Burial')
        const album = await call('create-album', {
            title: 'Untrue',
            albumType: 'ALBUM',
            artistIds: [credited],
        })
        expect(album).toMatchObject({
            title: 'Untrue',
            artists: [{ id: credited, name: 'Burial' }],
        })
        expect(await call('list-albums', { artistId: credited })).toMatchObject(
            { count: 1 },
        )
        expect(await call('get-artist', { id: artist.id })).toMatchObject({
            name: 'Burial',
        })
    })
})
