// Albums from MusicBrainz (#285), with covers from the Cover Art Archive. No
// key, but one request a second and a User-Agent that names the app. An
// album is a release group: the work, not one pressing of it.
//   https://musicbrainz.org/doc/MusicBrainz_API
//   https://musicbrainz.org/doc/Cover_Art_Archive/API

import { ValidationError } from '../domain/errors'
import {
    type AlbumDraft,
    type CatalogSource,
    isoDate,
    SUGGESTION_LIMIT,
    type Suggestion,
    yearOf,
} from './domain'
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
): AlbumDraft {
    return {
        title: rg.title,
        albumType: albumTypeOf(rg),
        releasedAt: isoDate(rg['first-release-date']),
        musicbrainzId: rg.id,
        artists: (rg['artist-credit'] ?? []).map((c) => c.name),
        coverUrl,
        source: { name: 'MusicBrainz', id: rg.id, url: `${PAGE}/${rg.id}` },
    }
}

export function createMusicBrainzSource(
    upstream: Upstream,
    covers: Upstream,
): CatalogSource<AlbumDraft> {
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
            if (!UUID.test(id)) {
                throw new ValidationError(`Invalid MusicBrainz id: ${id}`)
            }
            const rg = await upstream.json<MbReleaseGroup>(
                `${BASE}/release-group/${id}?inc=artist-credits&fmt=json`,
                undefined,
                { entity: 'Album', id },
            )
            // Only offer a cover that exists: the draft's URL gets saved.
            const cover = `${COVERS}/${rg.id}/front-500`
            return toAlbumDraft(rg, (await covers.exists(cover)) ? cover : null)
        },
    }
}
