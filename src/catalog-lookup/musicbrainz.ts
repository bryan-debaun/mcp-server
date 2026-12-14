// Albums from MusicBrainz (#285), with covers from the Cover Art Archive. No
// key, but one request a second and a User-Agent that names the app. An
// album is a release group: the work, not one pressing of it.
//
// An album can also be found by its barcode, or by its Spotify link, whose
// barcode Spotify knows (#284). Its track list comes from one release of the
// group, chosen to stand for it (`representativeRelease`).
//   https://musicbrainz.org/doc/MusicBrainz_API
//   https://musicbrainz.org/doc/Cover_Art_Archive/API

import { barcodeForms, normalizeBarcode } from '../domain/barcode'
import { NotFoundError, ValidationError } from '../domain/errors'
import { isMusicBrainzId } from '../domain/musicbrainz-id'
import { spotifyId } from '../domain/spotify'
import type { AlbumTrack } from '../kinds/albums/domain'
import {
    type AlbumCatalogSource,
    type AlbumDetails,
    type AlbumDraft,
    isoDate,
    SUGGESTION_LIMIT,
    type Suggestion,
    yearOf,
} from './domain'
import type { SpotifyBarcodes } from './spotify'
import type { Upstream } from './upstream'

const BASE = 'https://musicbrainz.org/ws/2'
const PAGE = 'https://musicbrainz.org/release-group'
const COVERS = 'https://coverartarchive.org/release-group'

export interface MbReleaseGroup {
    id: string
    title: string
    'primary-type'?: string | null
    'secondary-types'?: string[]
    'first-release-date'?: string
    'artist-credit'?: { name: string; joinphrase?: string }[]
}

export interface MbSearch {
    'release-groups': MbReleaseGroup[]
}

export interface MbTrack {
    position: number
    number?: string
    title: string
    length?: number | null
    recording?: { length?: number | null; isrcs?: string[] }
}

export interface MbMedium {
    position: number
    format?: string | null
    'track-count'?: number
    tracks?: MbTrack[]
}

export interface MbRelease {
    id: string
    title?: string
    status?: string | null
    date?: string
    barcode?: string | null
    media?: MbMedium[]
    'release-group'?: { id: string }
}

/** A release group's releases: `GET /release?release-group=`. */
export interface MbBrowse {
    releases: MbRelease[]
}

/** Releases found by barcode: `GET /release?query=barcode:`. */
export interface MbReleaseSearch {
    releases: MbRelease[]
}

/** "Simon & Garfunkel", "Jay-Z & Kanye West": the credit as printed. */
const creditOf = (rg: MbReleaseGroup) =>
    (rg['artist-credit'] ?? [])
        .map((c) => c.name + (c.joinphrase ?? ''))
        .join('')
        .trim() || null

/** The library's album type for a release group's primary and secondary types. */
export function albumTypeOf(rg: MbReleaseGroup): AlbumDraft['albumType'] {
    const secondary = rg['secondary-types'] ?? []
    if (secondary.includes('Live')) return 'LIVE'
    if (secondary.includes('Compilation')) return 'COMPILATION'
    if (rg['primary-type'] === 'EP') return 'EP'
    if (rg['primary-type'] === 'Single') return 'SINGLE'
    return 'ALBUM'
}

/** Lucene's special characters escaped, so a title is searched as typed. */
export function luceneEscape(text: string): string {
    return text.replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, '\\$1')
}

export function toAlbumSuggestions(body: MbSearch): Suggestion[] {
    return body['release-groups'].slice(0, SUGGESTION_LIMIT).map((rg) => ({
        lookupId: rg.id,
        title: rg.title,
        year: yearOf(isoDate(rg['first-release-date'])),
        credit: creditOf(rg),
        // Not every release group has art; a missing one is a 404 image.
        imageUrl: `${COVERS}/${rg.id}/front-250`,
        source: { name: 'MusicBrainz', id: rg.id, url: `${PAGE}/${rg.id}` },
    }))
}

export function toAlbumDraft(
    rg: MbReleaseGroup,
    coverUrl: string | null,
    found: { upc?: string | null; spotifyId?: string | null } = {},
): AlbumDraft {
    return {
        title: rg.title,
        albumType: albumTypeOf(rg),
        releasedAt: isoDate(rg['first-release-date']),
        musicbrainzId: rg.id,
        upc: found.upc ?? null,
        spotifyId: found.spotifyId ?? null,
        artists: (rg['artist-credit'] ?? []).map((c) => c.name),
        coverUrl,
        source: { name: 'MusicBrainz', id: rg.id, url: `${PAGE}/${rg.id}` },
    }
}

/** What an album lookup was given, by its shape. */
export type AlbumKey =
    | { kind: 'group'; id: string }
    | { kind: 'barcode'; barcode: string }
    | { kind: 'spotify'; id: string }

/**
 * A MusicBrainz release-group id, a barcode (UPC-A or EAN-13; spaces and
 * hyphens allowed), or a Spotify album id, URI or link. Anything else is a
 * `ValidationError`.
 */
export function albumKeyOf(value: string): AlbumKey {
    const text = value.trim()
    if (isMusicBrainzId(text)) return { kind: 'group', id: text.toLowerCase() }
    if (/^[\d\s-]+$/.test(text)) {
        const barcode = normalizeBarcode(text)
        if (!barcode) {
            throw new ValidationError(
                `Invalid UPC: ${text} is not a UPC-A (12 digits) or EAN-13 (13 digits)`,
            )
        }
        return { kind: 'barcode', barcode }
    }
    try {
        return { kind: 'spotify', id: spotifyId(text, 'album') }
    } catch {
        throw new ValidationError(
            `Invalid album id: ${text} is not a MusicBrainz release-group id, a UPC or EAN, or a Spotify album link`,
        )
    }
}

// "2007" sorts after "2007-10-10": a release dated to the day is the one
// that came out then; one dated to the year may be any time in it.
const sortableDate = (date: string | undefined) =>
    date ? `${date}-99-99`.slice(0, 10) : '9999-99-99'

/**
 * The release that stands for its group: official first, then the earliest
 * (by a precise date), then the fewest discs (the plain edition, not the
 * box set), then one with a barcode, then by id so the choice is stable.
 */
export function representativeRelease(releases: MbRelease[]): MbRelease | null {
    const ranked = releases
        .filter((r) => (r.media ?? []).length > 0)
        .sort(
            (a, b) =>
                Number(b.status === 'Official') -
                    Number(a.status === 'Official') ||
                sortableDate(a.date).localeCompare(sortableDate(b.date)) ||
                (a.media?.length ?? 0) - (b.media?.length ?? 0) ||
                Number(Boolean(b.barcode)) - Number(Boolean(a.barcode)) ||
                a.id.localeCompare(b.id),
        )
    return ranked[0] ?? null
}

/** A release's tracks, disc by disc, in the library's terms. */
export function toAlbumTracks(release: MbRelease): AlbumTrack[] {
    return (release.media ?? []).flatMap((medium) =>
        (medium.tracks ?? []).map((t) => ({
            disc: medium.position,
            position: t.position,
            number: t.number || String(t.position),
            title: t.title,
            lengthMs: t.length ?? t.recording?.length ?? null,
            isrc: t.recording?.isrcs?.[0] ?? null,
        })),
    )
}

export function createMusicBrainzSource(
    upstream: Upstream,
    covers: Upstream,
    /** Barcodes of Spotify albums; without it, Spotify links are refused. */
    spotifyBarcodes?: SpotifyBarcodes,
): AlbumCatalogSource {
    /** The front cover's URL, if the Cover Art Archive has one. */
    async function coverOf(group: string): Promise<string | null> {
        const cover = `${COVERS}/${group}/front-500`
        return (await covers.exists(cover)) ? cover : null
    }

    async function draftOf(
        id: string,
        found: { upc?: string | null; spotifyId?: string | null } = {},
    ): Promise<AlbumDraft> {
        const rg = await upstream.json<MbReleaseGroup>(
            `${BASE}/release-group/${id}?inc=artist-credits&fmt=json`,
            undefined,
            { entity: 'Album', id },
        )
        // Only offer a cover that exists: the draft's URL gets saved.
        return toAlbumDraft(rg, await coverOf(rg.id), found)
    }

    /** The release group of the release with this barcode, in either form. */
    async function groupOf(barcode: string): Promise<string> {
        for (const form of barcodeForms(barcode)) {
            const params = new URLSearchParams({
                query: `barcode:${form}`,
                limit: '5',
                fmt: 'json',
            })
            const found = await upstream.json<MbReleaseSearch>(
                `${BASE}/release/?${params}`,
            )
            const hit = found.releases.find(
                (r) => r.barcode === form && r['release-group']?.id,
            )
            if (hit?.['release-group']) return hit['release-group'].id
        }
        throw new NotFoundError('Album', barcode)
    }

    return {
        async suggest(query) {
            const params = new URLSearchParams({
                query: luceneEscape(query),
                fmt: 'json',
                limit: String(SUGGESTION_LIMIT),
            })
            return toAlbumSuggestions(
                await upstream.json<MbSearch>(
                    `${BASE}/release-group/?${params}`,
                ),
            )
        },
        async lookup(id) {
            const key = albumKeyOf(id)
            if (key.kind === 'group') return draftOf(key.id)
            if (key.kind === 'barcode') {
                return draftOf(await groupOf(key.barcode), {
                    upc: key.barcode,
                })
            }
            if (!spotifyBarcodes) {
                throw new ValidationError(
                    'Invalid album id: looking up by Spotify link is not available',
                )
            }
            const upc = await spotifyBarcodes(key.id)
            if (!upc) throw new NotFoundError('Album', key.id)
            return draftOf(await groupOf(upc), { upc, spotifyId: key.id })
        },
        async details(id): Promise<AlbumDetails> {
            if (!isMusicBrainzId(id)) {
                throw new ValidationError(`Invalid MusicBrainz id: ${id}`)
            }
            const params = new URLSearchParams({
                'release-group': id,
                inc: 'media',
                limit: '100',
                fmt: 'json',
            })
            const browse = await upstream.json<MbBrowse>(
                `${BASE}/release?${params}`,
                undefined,
                { entity: 'Album', id },
            )
            const chosen = representativeRelease(browse.releases)
            const coverUrl = await coverOf(id)
            if (!chosen) return { tracks: [], barcode: null, coverUrl }
            const release = await upstream.json<MbRelease>(
                `${BASE}/release/${chosen.id}?inc=recordings+isrcs&fmt=json`,
                undefined,
                { entity: 'Album', id },
            )
            return {
                tracks: toAlbumTracks(release),
                barcode: normalizeBarcode(release.barcode ?? ''),
                coverUrl,
            }
        },
    }
}
