import { describe, expect, it } from 'vitest'
import {
    createIgdbSource,
    createTwitchToken,
    platformOf,
    quoted,
} from '../../src/catalog-lookup/igdb'
import {
    albumTypeOf,
    createMusicBrainzSource,
    luceneEscape,
} from '../../src/catalog-lookup/musicbrainz'
import {
    createOpenLibrarySource,
    pickIsbn,
} from '../../src/catalog-lookup/open-library'
import { createTmdbSource } from '../../src/catalog-lookup/tmdb'
import { createUpstream } from '../../src/catalog-lookup/upstream'
import {
    NotFoundError,
    SourceUnavailableError,
    ValidationError,
} from '../../src/domain/errors'
import { fixture, replayFetch } from '../support/catalog-fixtures'

const upstreamFor = (fetch: typeof globalThis.fetch) =>
    createUpstream({ name: 'Test', fetch, userAgent: 'test-agent' })

const headersOf = (init: RequestInit) => init.headers as Record<string, string>

// --- Open Library ------------------------------------------------------------

describe('Open Library books (#285)', () => {
    const DUNE = '9780441172719'
    const replay = () =>
        replayFetch([
            ['/api/books', fixture('open-library-books')],
            ['q=isbn', fixture('open-library-search-isbn')],
            ['/works/OL893414W.json', fixture('open-library-work')],
            ['/search.json', fixture('open-library-search')],
        ])

    it('prefers an English-language ISBN from the many a work lists', () => {
        // Greek, Spanish, Brazilian … then 0425103811, an English ISBN-10.
        expect(pickIsbn(['9789606232237', '849759682X', '0425103811'])).toBe(
            '9780425103814',
        )
        expect(pickIsbn(['9789606232237'])).toBe('9789606232237')
        expect(pickIsbn(['bad'])).toBeNull()
        expect(pickIsbn(undefined)).toBeNull()
    })

    it('suggests works with an ISBN to look up', async () => {
        const { fetch, calls } = replay()
        const books = createOpenLibrarySource(upstreamFor(fetch))
        const suggestions = await books.suggest('dune')
        expect(suggestions).toHaveLength(3)
        expect(suggestions[0]).toEqual({
            lookupId: '9780425103814',
            title: 'Dune',
            year: 1965,
            credit: 'Frank Herbert',
            imageUrl: 'https://covers.openlibrary.org/b/id/11481354-S.jpg',
            source: {
                name: 'Open Library',
                id: expect.stringMatching(/^OL\d+W$/),
                url: expect.stringMatching(
                    /^https:\/\/openlibrary\.org\/works\/OL\d+W$/,
                ),
            },
        })
        expect(calls[0].url).toContain('q=dune')
        expect(headersOf(calls[0].init)['User-Agent']).toBe('test-agent')
    })

    it('looks up an ISBN-10 as its ISBN-13, with the first publication year and description', async () => {
        const { fetch, calls } = replay()
        const books = createOpenLibrarySource(upstreamFor(fetch))
        const draft = await books.lookup('0-441-17271-7')
        expect(draft).toMatchObject({
            title: 'Dune',
            isbn: DUNE,
            // The work was first published in 1965; this edition is 2020.
            publishedAt: '1965-01-01',
            authors: ['Frank Herbert'],
            coverUrl: 'https://covers.openlibrary.org/b/id/15110282-L.jpg',
            source: {
                name: 'Open Library',
                id: 'OL59726263M',
                url: 'https://openlibrary.org/books/OL59726263M',
            },
        })
        expect(draft.description).toMatch(/Arrakis/)
        expect(calls[0].url).toContain(`bibkeys=ISBN%3A${DUNE}`)
    })

    it("falls back to the edition's date when the work can't be read", async () => {
        const { fetch } = replayFetch([
            ['/api/books', fixture('open-library-books')],
            ['/search.json', { status: 503 }],
        ])
        const draft = await createOpenLibrarySource(upstreamFor(fetch)).lookup(
            DUNE,
        )
        expect(draft.publishedAt).toBe('2020-01-01')
        expect(draft.description).toBeNull()
    })

    it('an ISBN Open Library has never heard of is not found', async () => {
        const { fetch } = replayFetch([['/api/books', {}]])
        await expect(
            createOpenLibrarySource(upstreamFor(fetch)).lookup(DUNE),
        ).rejects.toThrow(NotFoundError)
    })

    it('refuses an invalid ISBN without calling out', async () => {
        const { fetch, calls } = replay()
        await expect(
            createOpenLibrarySource(upstreamFor(fetch)).lookup('9780441172718'),
        ).rejects.toThrow(ValidationError)
        expect(calls).toHaveLength(0)
    })
})

// --- TMDB ----------------------------------------------------------------------

describe('TMDB movies (#285)', () => {
    const replay = () =>
        replayFetch([
            ['/search/movie', fixture('tmdb-search')],
            ['/movie/329865', fixture('tmdb-movie')],
            ['/movie/1', { status: 404 }],
        ])

    it('suggests with the token as a bearer', async () => {
        const { fetch, calls } = replay()
        const movies = createTmdbSource(upstreamFor(fetch), 'tmdb-token')
        const [arrival] = await movies.suggest('arrival')
        expect(arrival).toEqual({
            lookupId: '329865',
            title: 'Arrival',
            year: 2016,
            credit: null,
            imageUrl:
                'https://image.tmdb.org/t/p/w92/pEzNVQfdzYDzVK0XqxERIw2x2se.jpg',
            source: {
                name: 'TMDB',
                id: '329865',
                url: 'https://www.themoviedb.org/movie/329865',
            },
        })
        expect(headersOf(calls[0].init).Authorization).toBe('Bearer tmdb-token')
        expect(calls[0].url).toContain('include_adult=false')
    })

    it('looks up a movie with its directors and IMDb id', async () => {
        const { fetch } = replay()
        const draft = await createTmdbSource(upstreamFor(fetch), 't').lookup(
            '329865',
        )
        expect(draft).toMatchObject({
            title: 'Arrival',
            releasedAt: '2016-11-10',
            tmdbId: '329865',
            imdbId: 'tt2543164',
            directors: ['Denis Villeneuve'],
            posterUrl:
                'https://image.tmdb.org/t/p/w500/pEzNVQfdzYDzVK0XqxERIw2x2se.jpg',
        })
        expect(draft.description).toMatch(/linguist/)
    })

    it('an unknown id is not found; a non-numeric one is refused', async () => {
        const { fetch } = replay()
        const movies = createTmdbSource(upstreamFor(fetch), 't')
        await expect(movies.lookup('1')).rejects.toThrow(NotFoundError)
        await expect(movies.lookup('tt2543164')).rejects.toThrow(
            ValidationError,
        )
    })

    it('without a token it is unavailable, and calls nothing', async () => {
        const { fetch, calls } = replay()
        const movies = createTmdbSource(upstreamFor(fetch), undefined)
        await expect(movies.suggest('arrival')).rejects.toThrow(
            /TMDB is not configured/,
        )
        await expect(movies.lookup('329865')).rejects.toThrow(
            SourceUnavailableError,
        )
        expect(calls).toHaveLength(0)
    })
})

// --- IGDB ------------------------------------------------------------------------

describe('IGDB games (#285)', () => {
    const credentials = { clientId: 'cid', clientSecret: 'secret' }
    const tokenReply = { access_token: 'app-token', expires_in: 5_000_000 }

    function replay(games: unknown = fixture('igdb-search')) {
        let tokens = 0
        const replayed = replayFetch([
            [
                'id.twitch.tv',
                () => ({
                    ...tokenReply,
                    access_token: `app-token-${++tokens}`,
                }),
            ],
            [
                'api.igdb.com',
                ({ init }: { init: RequestInit }) =>
                    String(init.body).includes('where id = 113112')
                        ? fixture('igdb-game')
                        : String(init.body).includes('where id =')
                          ? []
                          : games,
            ],
        ])
        const token = createTwitchToken(credentials, replayed.fetch)
        const source = createIgdbSource(
            upstreamFor(replayed.fetch),
            credentials,
            token,
        )
        return { ...replayed, source, tokens: () => tokens }
    }

    it('maps platforms to the ones the library records', () => {
        expect(platformOf('PlayStation 5')).toBe('PlayStation')
        expect(platformOf('Xbox Series X|S')).toBe('Xbox')
        expect(platformOf('PC (Microsoft Windows)')).toBe('PC')
        expect(platformOf('Mac')).toBe('PC')
        expect(platformOf('Nintendo Switch')).toBeNull()
        expect(platformOf('iOS')).toBeNull()
    })

    it('quotes a search term for the query language', () => {
        expect(quoted('Baldur\'s Gate "3"')).toBe('"Baldur\'s Gate \\"3\\""')
        expect(quoted('a\\b')).toBe('"a\\\\b"')
    })

    it('suggests with the developer as the credit', async () => {
        const { source, calls } = replay()
        const [hades] = await source.suggest('hades')
        expect(hades).toEqual({
            lookupId: '113112',
            title: 'Hades',
            year: 2020,
            credit: 'Supergiant Games',
            imageUrl:
                'https://images.igdb.com/igdb/image/upload/t_thumb/cob9kr.jpg',
            source: {
                name: 'IGDB',
                id: '113112',
                url: 'https://www.igdb.com/games/113112',
            },
        })
        const igdb = calls.find((c) => c.url.includes('api.igdb.com'))!
        expect(igdb.init.method).toBe('POST')
        expect(String(igdb.init.body)).toContain('search "hades";')
        expect(headersOf(igdb.init)['Client-ID']).toBe('cid')
        expect(headersOf(igdb.init).Authorization).toBe('Bearer app-token-1')
    })

    it('looks up a game: platforms deduplicated, developers only', async () => {
        const { source } = replay()
        expect(await source.lookup('113112')).toMatchObject({
            title: 'Hades',
            releasedAt: '2020-09-17',
            igdbId: '113112',
            platforms: ['Xbox', 'PlayStation', 'PC'],
            developers: ['Supergiant Games'],
            coverUrl:
                'https://images.igdb.com/igdb/image/upload/t_cover_big/cob9kr.jpg',
        })
    })

    it('an unknown id is not found; a non-numeric one is refused', async () => {
        const { source } = replay()
        await expect(source.lookup('999')).rejects.toThrow(NotFoundError)
        await expect(source.lookup('hades')).rejects.toThrow(ValidationError)
    })

    it('keeps the app token, and buys another when IGDB refuses it', async () => {
        let refused = false
        const { source, tokens } = replay()
        await source.suggest('hades')
        await source.suggest('hades ii')
        expect(tokens()).toBe(1)

        const flaky = replayFetch([
            ['id.twitch.tv', () => ({ ...tokenReply })],
            [
                'api.igdb.com',
                () => {
                    if (!refused) {
                        refused = true
                        return { status: 401 }
                    }
                    return fixture('igdb-search')
                },
            ],
        ])
        const retrying = createIgdbSource(
            upstreamFor(flaky.fetch),
            credentials,
            createTwitchToken(credentials, flaky.fetch),
        )
        expect(await retrying.suggest('hades')).toHaveLength(3)
        expect(
            flaky.calls.filter((c) => c.url.includes('id.twitch.tv')),
        ).toHaveLength(2)
    })

    it('without credentials it is unavailable, and calls nothing', async () => {
        const { fetch, calls } = replayFetch([])
        const source = createIgdbSource(
            upstreamFor(fetch),
            {},
            createTwitchToken({}, fetch),
        )
        await expect(source.suggest('hades')).rejects.toThrow(
            /IGDB is not configured/,
        )
        expect(calls).toHaveLength(0)
    })

    it('a refused Twitch token is unavailable', async () => {
        const { fetch } = replayFetch([['id.twitch.tv', { status: 400 }]])
        await expect(
            createTwitchToken(credentials, fetch).get(),
        ).rejects.toThrow(SourceUnavailableError)
    })
})

// --- MusicBrainz -------------------------------------------------------------------

describe('MusicBrainz albums (#285)', () => {
    const IN_RAINBOWS = '6e335887-60ba-38f0-95af-fae7774336bf'
    const replay = (cover: unknown = {}) =>
        replayFetch([
            ['/release-group/?', fixture('musicbrainz-search')],
            [
                `/release-group/${IN_RAINBOWS}?`,
                fixture('musicbrainz-release-group'),
            ],
            ['coverartarchive.org', cover],
        ])

    it('maps release-group types to album types', () => {
        expect(
            albumTypeOf({ id: '', title: '', 'primary-type': 'Album' }),
        ).toBe('ALBUM')
        expect(albumTypeOf({ id: '', title: '', 'primary-type': 'EP' })).toBe(
            'EP',
        )
        expect(
            albumTypeOf({ id: '', title: '', 'primary-type': 'Single' }),
        ).toBe('SINGLE')
        expect(
            albumTypeOf({
                id: '',
                title: '',
                'primary-type': 'Album',
                'secondary-types': ['Live'],
            }),
        ).toBe('LIVE')
        expect(
            albumTypeOf({
                id: '',
                title: '',
                'primary-type': 'Album',
                'secondary-types': ['Compilation'],
            }),
        ).toBe('COMPILATION')
    })

    it("escapes Lucene's operators so a title is searched as typed", () => {
        expect(luceneEscape('AC/DC: Live!')).toBe('AC\\/DC\\: Live\\!')
    })

    it('suggests release groups with the artist credit', async () => {
        const { fetch, calls } = replay()
        const source = createMusicBrainzSource(
            upstreamFor(fetch),
            upstreamFor(fetch),
        )
        const suggestions = await source.suggest('in rainbows')
        expect(suggestions[0]).toEqual({
            lookupId: IN_RAINBOWS,
            title: 'In Rainbows',
            year: 2007,
            credit: 'Radiohead',
            imageUrl: `https://coverartarchive.org/release-group/${IN_RAINBOWS}/front-250`,
            source: {
                name: 'MusicBrainz',
                id: IN_RAINBOWS,
                url: `https://musicbrainz.org/release-group/${IN_RAINBOWS}`,
            },
        })
        expect(suggestions.map((s) => s.year)).toEqual([2007, 2007, 2008])
        expect(calls[0].url).toContain('fmt=json')
    })

    it('looks up a release group, offering a cover only when one exists', async () => {
        const withCover = replay()
        const found = await createMusicBrainzSource(
            upstreamFor(withCover.fetch),
            upstreamFor(withCover.fetch),
        ).lookup(IN_RAINBOWS)
        expect(found).toEqual({
            title: 'In Rainbows',
            albumType: 'ALBUM',
            releasedAt: '2007-10-10',
            musicbrainzId: IN_RAINBOWS,
            upc: null,
            spotifyId: null,
            artists: ['Radiohead'],
            coverUrl: `https://coverartarchive.org/release-group/${IN_RAINBOWS}/front-500`,
            source: {
                name: 'MusicBrainz',
                id: IN_RAINBOWS,
                url: `https://musicbrainz.org/release-group/${IN_RAINBOWS}`,
            },
        })
        const head = withCover.calls.find((c) =>
            c.url.includes('coverartarchive'),
        )!
        expect(head.init.method).toBe('HEAD')

        const noCover = replay({ status: 404 })
        const bare = await createMusicBrainzSource(
            upstreamFor(noCover.fetch),
            upstreamFor(noCover.fetch),
        ).lookup(IN_RAINBOWS)
        expect(bare.coverUrl).toBeNull()
    })

    it('refuses an id that is not a MusicBrainz id, without calling out', async () => {
        const { fetch, calls } = replay()
        await expect(
            createMusicBrainzSource(
                upstreamFor(fetch),
                upstreamFor(fetch),
            ).lookup('in-rainbows'),
        ).rejects.toThrow(ValidationError)
        expect(calls).toHaveLength(0)
    })
})
