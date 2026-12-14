// The lookup use cases (#285): one source per kind, behind a short cache so
// someone typing, or reopening a form, doesn't spend the sources' quotas.

import { config } from '../config'
import { ValidationError } from '../domain/errors'
import type {
    AlbumCatalogSource,
    AlbumDetails,
    CatalogSource,
    DraftsByKind,
    LookupKind,
    Suggestion,
} from './domain'
import { createIgdbSource, createTwitchToken } from './igdb'
import { createMusicBrainzSource } from './musicbrainz'
import { createOpenLibrarySource } from './open-library'
import { createSpotifyAppToken, createSpotifyBarcodes } from './spotify'
import { createTmdbSource } from './tmdb'
import { createTtlCache, createUpstream, type Fetch } from './upstream'

export type CatalogSources = {
    [K in Exclude<LookupKind, 'album'>]: CatalogSource<DraftsByKind[K]>
} & { album: AlbumCatalogSource }

export interface CatalogLookupOperations {
    /** Up to 8 candidates for `query`; none for fewer than 2 characters. */
    suggest(kind: LookupKind, query: string): Promise<Suggestion[]>
    /** A draft of the work with this id (an ISBN for books). */
    lookup<K extends LookupKind>(kind: K, id: string): Promise<DraftsByKind[K]>
    /** An album's track list, barcode and cover, by its MusicBrainz id (#284). */
    albumDetails(musicbrainzId: string): Promise<AlbumDetails>
}

const MINUTE = 60_000
const MAX_QUERY = 200

export function createCatalogLookupOperations(
    sources: CatalogSources,
    now: () => number = Date.now,
): CatalogLookupOperations {
    const suggestions = createTtlCache<Suggestion[]>(10 * MINUTE, 500, now)
    const drafts = createTtlCache<unknown>(24 * 60 * MINUTE, 500, now)
    const details = createTtlCache<AlbumDetails>(24 * 60 * MINUTE, 200, now)
    return {
        async suggest(kind, query) {
            const q = query.trim().replace(/\s+/g, ' ')
            if (q.length < 2) return []
            if (q.length > MAX_QUERY) {
                throw new ValidationError(
                    `Invalid query: at most ${MAX_QUERY} characters`,
                )
            }
            return suggestions.get(`${kind}:${q.toLowerCase()}`, () =>
                sources[kind].suggest(q),
            )
        },
        async lookup(kind, id) {
            const key = id.trim()
            if (!key) throw new ValidationError('Invalid id: must not be empty')
            return drafts.get(`${kind}:${key}`, () =>
                sources[kind].lookup(key),
            ) as Promise<DraftsByKind[typeof kind]>
        },
        async albumDetails(musicbrainzId) {
            const key = musicbrainzId.trim().toLowerCase()
            return details.get(key, () => sources.album.details(key))
        },
    }
}

/** MusicBrainz and Open Library ask callers to say who they are. */
export const USER_AGENT =
    'bad-mcp/1.0 ( https://github.com/bryan-debaun/mcp-server )'

/** The real catalogs, credentials from config. `fetch` is for tests. */
export function productionCatalogSources(doFetch?: Fetch): CatalogSources {
    const upstream = (name: string, minGapMs: number, busyRetries = 0) =>
        createUpstream({
            name,
            minGapMs,
            busyRetries,
            fetch: doFetch,
            userAgent: USER_AGENT,
        })
    const credentials = {
        clientId: config.catalog.twitchClientId,
        clientSecret: config.catalog.twitchClientSecret,
    }
    return {
        book: createOpenLibrarySource(upstream('Open Library', 250)),
        movie: createTmdbSource(upstream('TMDB', 0), config.catalog.tmdbToken),
        videogame: createIgdbSource(
            upstream('IGDB', 260),
            credentials,
            createTwitchToken(credentials, doFetch),
        ),
        album: createMusicBrainzSource(
            upstream('MusicBrainz', 1100, 2),
            upstream('Cover Art Archive', 0),
            createSpotifyBarcodes(
                upstream('Spotify', 0),
                createSpotifyAppToken(
                    {
                        clientId: config.spotify.clientId,
                        clientSecret: config.spotify.clientSecret,
                    },
                    doFetch,
                ),
            ),
        ),
    }
}
