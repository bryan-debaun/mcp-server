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

vi.mock('../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(),
    resolveAppRole: vi.fn(),
}))

import { resolveAppRole, verifyAccessToken } from '../../src/auth/jwt'
import { createMusicBrainzSource } from '../../src/catalog-lookup/musicbrainz'
import { createOpenLibrarySource } from '../../src/catalog-lookup/open-library'
import { createTmdbSource } from '../../src/catalog-lookup/tmdb'
import { createUpstream } from '../../src/catalog-lookup/upstream'
import { createServices } from '../../src/composition'
import { createHttpApp } from '../../src/http/server'
import {
    fixture,
    offlineCatalogSources,
    replayFetch,
} from '../support/catalog-fixtures'
import { memoryKindRepositories } from '../support/in-memory-composition'

// The suggest and lookup routes (#285) over recorded catalog responses: admin
// only, mounted before the kinds' `/{id}` routes, and a catalog's failure
// answered as the catalog's, not the form's.
const IN_RAINBOWS = '6e335887-60ba-38f0-95af-fae7774336bf'

const { fetch } = replayFetch([
    ['/api/books', fixture('open-library-books')],
    ['q=isbn', fixture('open-library-search-isbn')],
    ['/works/OL893414W.json', fixture('open-library-work')],
    ['openlibrary.org/search.json', fixture('open-library-search')],
    ['/search/movie', fixture('tmdb-search')],
    ['/movie/329865', fixture('tmdb-movie')],
    ['/movie/1?', { status: 404 }],
    ['/release-group/?', { status: 503 }],
    ['/release/?', fixture('mb-barcode')],
    [`/release-group/${IN_RAINBOWS}?`, fixture('musicbrainz-release-group')],
    ['coverartarchive.org', {}],
])
const upstream = createUpstream({ name: 'Test', fetch, userAgent: 'test' })
const named = (name: string) =>
    createUpstream({ name, fetch, userAgent: 'test' })

let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    const clock = () => new Date('2026-12-14T12:00:00.000Z')
    app = await createHttpApp({
        services: createServices({
            clock,
            kinds: memoryKindRepositories(clock),
            catalogSources: {
                ...offlineCatalogSources(),
                book: createOpenLibrarySource(upstream),
                movie: createTmdbSource(upstream, 'token'),
                album: createMusicBrainzSource(named('MusicBrainz'), upstream),
            },
        }),
    })
})

beforeEach(() => {
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

const admin = (path: string) => {
    asAdmin()
    return request(app)
        .get(path)
        .set('X-Mcp-Api-Key', gatewayKey.value)
        .set('Authorization', 'Bearer t')
}

describe('catalog lookup routes (#285)', () => {
    it('are admin only: the gateway key alone, or a reader, is refused', async () => {
        const keyOnly = await request(app)
            .get('/api/books/suggest?q=dune')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(keyOnly.status).toBe(401)

        ;(verifyAccessToken as any).mockResolvedValue({ sub: '4' })
        ;(resolveAppRole as any).mockResolvedValue({
            role: 'user',
            isAdmin: false,
        })
        const reader = await request(app)
            .get('/api/movies/lookup?tmdbId=329865')
            .set('X-Mcp-Api-Key', gatewayKey.value)
            .set('Authorization', 'Bearer t')
        expect(reader.status).toBe(403)
    })

    it('GET /api/books/suggest is not taken for a book id', async () => {
        const res = await admin('/api/books/suggest?q=dune')
        expect(res.status).toBe(200)
        expect(res.body.suggestions).toHaveLength(3)
        expect(res.body.suggestions[0]).toMatchObject({
            title: 'Dune',
            lookupId: '9780425103814',
            source: { name: 'Open Library' },
        })
    })

    it('GET /api/books/lookup drafts a book from an ISBN', async () => {
        const res = await admin('/api/books/lookup?isbn=978-0-441-17271-9')
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({
            title: 'Dune',
            isbn: '9780441172719',
            publishedAt: '1965-01-01',
            authors: ['Frank Herbert'],
        })
    })

    it('an invalid ISBN is 400', async () => {
        const res = await admin('/api/books/lookup?isbn=12345')
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/Invalid ISBN/)
    })

    it('GET /api/movies/suggest and /lookup', async () => {
        const suggest = await admin('/api/movies/suggest?q=arrival')
        expect(suggest.status).toBe(200)
        expect(suggest.body.suggestions[0]).toMatchObject({
            lookupId: '329865',
            year: 2016,
        })
        const lookup = await admin('/api/movies/lookup?tmdbId=329865')
        expect(lookup.status).toBe(200)
        expect(lookup.body).toMatchObject({
            tmdbId: '329865',
            imdbId: 'tt2543164',
            directors: ['Denis Villeneuve'],
            source: { name: 'TMDB' },
        })
    })

    it('a movie TMDB has never heard of is 404', async () => {
        expect((await admin('/api/movies/lookup?tmdbId=1')).status).toBe(404)
    })

    it('GET /api/albums/lookup drafts a release group', async () => {
        const res = await admin(
            `/api/albums/lookup?musicbrainzId=${IN_RAINBOWS}`,
        )
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({
            title: 'In Rainbows',
            albumType: 'ALBUM',
            artists: ['Radiohead'],
        })
    })

    it('GET /api/albums/lookup also finds an album by barcode (#284)', async () => {
        const res = await admin('/api/albums/lookup?upc=634904032425')
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body).toMatchObject({
            title: 'In Rainbows',
            musicbrainzId: IN_RAINBOWS,
            upc: '634904032425',
            spotifyId: null,
        })
    })

    it('an album lookup takes exactly one id', async () => {
        const both = await admin(
            `/api/albums/lookup?musicbrainzId=${IN_RAINBOWS}&upc=634904032425`,
        )
        expect(both.status).toBe(400)
        expect(both.body.message ?? both.body.error).toMatch(/exactly one/)
        expect(
            (await admin('/api/albums/lookup?upc=634904032424')).status,
        ).toBe(400)
    })

    it('a catalog that is down is 503, naming the catalog', async () => {
        const res = await admin('/api/albums/suggest?q=in%20rainbows')
        expect(res.status).toBe(503)
        expect(res.body.error).toBe('MusicBrainz is unavailable')
    })

    it('GET /api/videogames/suggest answers from its source', async () => {
        const res = await admin('/api/videogames/suggest?q=hades')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ suggestions: [] })
    })

    it('a missing query parameter is 400', async () => {
        expect((await admin('/api/books/suggest')).status).toBe(400)
        expect((await admin('/api/albums/lookup')).status).toBe(400)
    })
})
