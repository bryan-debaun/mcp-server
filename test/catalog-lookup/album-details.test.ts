// Albums by barcode and Spotify link, and their track lists (#284), on
// recorded MusicBrainz responses: In Rainbows, whose first release was the
// 2007 download.

import { describe, expect, it } from 'vitest'
import {
    albumKeyOf,
    createMusicBrainzSource,
    type MbRelease,
    representativeRelease,
    toAlbumTracks,
} from '../../src/catalog-lookup/musicbrainz'
import {
    createSpotifyAppToken,
    createSpotifyBarcodes,
} from '../../src/catalog-lookup/spotify'
import { createUpstream } from '../../src/catalog-lookup/upstream'
import {
    NotFoundError,
    SourceUnavailableError,
    ValidationError,
} from '../../src/domain/errors'
import { fixture, replayFetch } from '../support/catalog-fixtures'

const IN_RAINBOWS = '6e335887-60ba-38f0-95af-fae7774336bf'
const DOWNLOAD = 'd4e08a8b-375d-474d-b960-9aaad7c04d30'
const UPC = '634904032425'
const SPOTIFY_ID = '5vkqYmiPBYLaalcmjujWxK'
const COVER = `https://coverartarchive.org/release-group/${IN_RAINBOWS}/front-500`

const upstreamFor = (fetch: typeof globalThis.fetch) =>
    createUpstream({ name: 'Test', fetch, userAgent: 'test-agent' })

/** The barcode search, answering only for the form given. */
const barcodeHits = (form: string) => {
    const search = fixture<{ releases: MbRelease[] }>('mb-barcode')
    return {
        ...search,
        releases: search.releases.map((r) => ({ ...r, barcode: form })),
    }
}

const replay = (
    search: (url: string) => unknown = () => fixture('mb-barcode'),
) =>
    replayFetch([
        ['/release/?', ({ url }: { url: string }) => search(url)],
        ['/release?', fixture('mb-browse')],
        [`/release/${DOWNLOAD}?`, fixture('mb-release')],
        [
            `/release-group/${IN_RAINBOWS}?`,
            fixture('musicbrainz-release-group'),
        ],
        ['coverartarchive.org', {}],
    ])

const sourceOver = (
    fetch: typeof globalThis.fetch,
    spotify?: (id: string) => Promise<string | null>,
) => createMusicBrainzSource(upstreamFor(fetch), upstreamFor(fetch), spotify)

describe('album lookup keys (#284)', () => {
    it('tells a release group, a barcode and a Spotify album apart', () => {
        expect(albumKeyOf(IN_RAINBOWS.toUpperCase())).toEqual({
            kind: 'group',
            id: IN_RAINBOWS,
        })
        expect(albumKeyOf(' 6349-0403-2425 ')).toEqual({
            kind: 'barcode',
            barcode: UPC,
        })
        expect(albumKeyOf(`spotify:album:${SPOTIFY_ID}`)).toEqual({
            kind: 'spotify',
            id: SPOTIFY_ID,
        })
        expect(
            albumKeyOf(`https://open.spotify.com/album/${SPOTIFY_ID}?si=abc`),
        ).toEqual({ kind: 'spotify', id: SPOTIFY_ID })
    })

    it('refuses a barcode with a wrong check digit, and anything else', () => {
        expect(() => albumKeyOf('634904032424')).toThrow('Invalid UPC')
        expect(() => albumKeyOf('in-rainbows')).toThrow(ValidationError)
        expect(() => albumKeyOf('in-rainbows')).toThrow('Invalid album id')
    })
})

describe('the release that stands for a group (#284)', () => {
    it('picks the first release: In Rainbows the download', () => {
        expect(representativeRelease(fixture('mb-browse').releases)?.id).toBe(
            DOWNLOAD,
        )
    })

    it('prefers official, then a precise early date, then fewer discs, then a barcode', () => {
        const release = (id: string, extra: Partial<MbRelease>): MbRelease => ({
            id,
            status: 'Official',
            date: '2007-10-10',
            media: [{ position: 1 }],
            ...extra,
        })
        const pick = (...releases: MbRelease[]) =>
            representativeRelease(releases)?.id
        expect(
            pick(
                release('a', { status: 'Bootleg', date: '2007-01-01' }),
                release('b', {}),
            ),
        ).toBe('b')
        // "2007" could be any day that year; the dated one came out first.
        expect(pick(release('a', { date: '2007' }), release('b', {}))).toBe('b')
        expect(
            pick(
                release('a', { media: [{ position: 1 }, { position: 2 }] }),
                release('b', {}),
            ),
        ).toBe('b')
        expect(pick(release('a', {}), release('b', { barcode: UPC }))).toBe('b')
        expect(pick(release('b', {}), release('a', {}))).toBe('a')
        // No discs listed, nothing to take tracks from.
        expect(pick(release('a', { media: [] }))).toBeUndefined()
    })

    it("maps a release's tracks, disc by disc", () => {
        const tracks = toAlbumTracks(fixture('mb-release'))
        expect(tracks).toHaveLength(10)
        expect(tracks[0]).toEqual({
            disc: 1,
            position: 1,
            number: '1',
            title: '15 Step',
            lengthMs: 238120,
            isrc: 'GBSTK0700001',
        })
        expect(tracks.map((t) => t.position)).toEqual([
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
        ])
    })
})

describe('MusicBrainz album lookups by barcode and Spotify link (#284)', () => {
    it('finds the release group by barcode, keeping the barcode on the draft', async () => {
        const { fetch, calls } = replay()
        const draft = await sourceOver(fetch).lookup(UPC)
        expect(draft).toMatchObject({
            title: 'In Rainbows',
            musicbrainzId: IN_RAINBOWS,
            upc: UPC,
            spotifyId: null,
            coverUrl: COVER,
        })
        expect(calls[0].url).toContain(`query=barcode%3A${UPC}`)
    })

    it('tries the EAN-13 form when the UPC form is not recorded', async () => {
        const ean = `0${UPC}`
        const { fetch, calls } = replay((url) =>
            url.includes(ean) ? barcodeHits(ean) : { releases: [] },
        )
        const draft = await sourceOver(fetch).lookup(UPC)
        expect(draft.musicbrainzId).toBe(IN_RAINBOWS)
        expect(draft.upc).toBe(UPC)
        expect(calls.filter((c) => c.url.includes('barcode'))).toHaveLength(2)
    })

    it('is a NotFoundError when MusicBrainz does not know the barcode', async () => {
        const { fetch } = replay(() => ({ releases: [] }))
        await expect(sourceOver(fetch).lookup(UPC)).rejects.toBeInstanceOf(
            NotFoundError,
        )
    })

    it("finds a Spotify album by Spotify's barcode for it", async () => {
        const { fetch } = replay()
        const asked: string[] = []
        const draft = await sourceOver(fetch, async (id) => {
            asked.push(id)
            return UPC
        }).lookup(`https://open.spotify.com/album/${SPOTIFY_ID}`)
        expect(asked).toEqual([SPOTIFY_ID])
        expect(draft).toMatchObject({
            musicbrainzId: IN_RAINBOWS,
            upc: UPC,
            spotifyId: SPOTIFY_ID,
        })
    })

    it('is a NotFoundError when Spotify has no barcode, and refused without Spotify', async () => {
        const { fetch, calls } = replay()
        await expect(
            sourceOver(fetch, async () => null).lookup(SPOTIFY_ID),
        ).rejects.toBeInstanceOf(NotFoundError)
        await expect(sourceOver(fetch).lookup(SPOTIFY_ID)).rejects.toThrow(
            ValidationError,
        )
        expect(calls).toHaveLength(0)
    })
})

describe('MusicBrainz album details (#284)', () => {
    it("fetches the representative release's tracks, barcode and the group's cover", async () => {
        const { fetch, calls } = replay()
        const details = await sourceOver(fetch).details(IN_RAINBOWS)
        expect(details.tracks).toHaveLength(10)
        expect(details.tracks[9]).toMatchObject({
            disc: 1,
            position: 10,
            title: 'Videotape',
        })
        // The download had no barcode.
        expect(details.barcode).toBeNull()
        expect(details.coverUrl).toBe(COVER)
        expect(calls[0].url).toContain(`release-group=${IN_RAINBOWS}`)
        expect(
            calls.find((c) => c.url.includes(`/release/${DOWNLOAD}`))?.url,
        ).toContain('inc=recordings+isrcs')
    })

    it('is empty when the group has no releases, and refuses a non-id', async () => {
        const { fetch } = replayFetch([
            ['/release?', { releases: [] }],
            ['coverartarchive.org', { status: 404 }],
        ])
        expect(await sourceOver(fetch).details(IN_RAINBOWS)).toEqual({
            tracks: [],
            barcode: null,
            coverUrl: null,
        })
        await expect(sourceOver(fetch).details('in-rainbows')).rejects.toThrow(
            ValidationError,
        )
    })
})

describe('Spotify album barcodes (#284)', () => {
    const credentials = { clientId: 'id', clientSecret: 'secret' }
    const spotify = (
        albumReply: unknown = {
            external_ids: { upc: '634904032463' },
        },
    ) =>
        replayFetch([
            [
                'accounts.spotify.com/api/token',
                { access_token: 'app-token', expires_in: 3600 },
            ],
            ['api.spotify.com/v1/albums/', albumReply],
        ])

    it('asks with an app token, bought once', async () => {
        const { fetch, calls } = spotify()
        const barcodes = createSpotifyBarcodes(
            upstreamFor(fetch),
            createSpotifyAppToken(credentials, fetch),
        )
        expect(await barcodes(SPOTIFY_ID)).toBe('634904032463')
        expect(await barcodes(SPOTIFY_ID)).toBe('634904032463')
        const tokenCalls = calls.filter((c) => c.url.includes('accounts'))
        expect(tokenCalls).toHaveLength(1)
        expect(tokenCalls[0].init.body).toBe('grant_type=client_credentials')
        expect(
            (tokenCalls[0].init.headers as Record<string, string>)
                .Authorization,
        ).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`)
        const album = calls.find((c) => c.url.includes('/v1/albums/'))!
        expect(album.url).toBe(
            `https://api.spotify.com/v1/albums/${SPOTIFY_ID}`,
        )
        expect(
            (album.init.headers as Record<string, string>).Authorization,
        ).toBe('Bearer app-token')
    })

    it('is null for an album without a valid barcode', async () => {
        const { fetch } = spotify({ external_ids: {} })
        const barcodes = createSpotifyBarcodes(
            upstreamFor(fetch),
            createSpotifyAppToken(credentials, fetch),
        )
        expect(await barcodes(SPOTIFY_ID)).toBeNull()
    })

    it('buys a new token once when Spotify refuses the old one', async () => {
        let refusals = 1
        const { fetch, calls } = spotify(() =>
            refusals-- > 0
                ? { status: 401 }
                : { external_ids: { upc: '634904032463' } },
        )
        const barcodes = createSpotifyBarcodes(
            upstreamFor(fetch),
            createSpotifyAppToken(credentials, fetch),
        )
        expect(await barcodes(SPOTIFY_ID)).toBe('634904032463')
        expect(calls.filter((c) => c.url.includes('accounts'))).toHaveLength(2)
    })

    it('is unavailable without credentials, calling nobody', async () => {
        const { fetch, calls } = spotify()
        const barcodes = createSpotifyBarcodes(
            upstreamFor(fetch),
            createSpotifyAppToken({}, fetch),
        )
        await expect(barcodes(SPOTIFY_ID)).rejects.toBeInstanceOf(
            SourceUnavailableError,
        )
        expect(calls).toHaveLength(0)
    })
})
