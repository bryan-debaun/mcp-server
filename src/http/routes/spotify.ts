// The Spotify routes, Zod-first (ADR 0010, #219). They replace both the TSOA
// `SpotifyController`, which only ever supplied the spec, and the hand-written
// handlers in `spotify-route.ts`, which were registered first and so served
// every request. The behaviour is the handlers'; the contract is the
// controller's, unchanged.

import { z } from 'zod'
import '../../openapi/extend'
import { logger } from '../../logger'
import { httpError } from '../http-error'
import { getPlayback } from '../playback-store'
import { defineRoute, type ZodRoute } from '../zod-route'

// ---------------------------------------------------------------------------
// The published shapes, as TSOA wrote them. The liked tracks and playlists
// are the subset of Spotify's payload the website needs; the routes send the
// whole payload, so these are not strict.
// ---------------------------------------------------------------------------

const TrackSchema = z
    .object({
        id: z.string(),
        title: z.string(),
        artists: z.array(z.string()),
        album: z.string().nullable().optional(),
        albumId: z.string().nullable().optional().openapi({
            description:
                "Spotify's id for the album, to match one in the library; null when it has none",
        }),
        duration_ms: z.number(),
    })
    .openapi('Track')

const DeviceSchema = z
    .object({
        id: z.string().optional(),
        name: z.string().optional(),
        volume_percent: z.number().optional(),
    })
    .openapi('Device')

export const PlaybackStateSchema = z
    .object({
        source: z.literal('spotify').openapi({ nullable: false } as any),
        timestamp: z.string(),
        is_playing: z.boolean(),
        progress_ms: z.number().nullable().optional(),
        track: z.union([TrackSchema, z.null()]).optional(),
        device: z.union([DeviceSchema, z.null()]).optional(),
        repeat_state: z
            .enum(['track', 'context', 'off'])
            .nullable()
            .optional()
            .openapi({ enum: ['track', 'context', 'off', null] as any }),
        shuffle_state: z.boolean().nullable().optional(),
    })
    .openapi('PlaybackState')

const LikedTrackItemSchema = z
    .object({
        added_at: z.string(),
        track: z.object({
            id: z.string(),
            name: z.string(),
            artists: z.array(z.object({ name: z.string() })),
            album: z
                .object({
                    id: z.string().optional(),
                    name: z.string().optional(),
                })
                .nullable()
                .optional(),
            duration_ms: z.number(),
        }),
    })
    .openapi('LikedTrackItem', {
        description:
            'Minimal typed responses for client generation. These intentionally mirror\nthe subset of fields the website currently needs — the adapter returns\nthe full Spotify payload for liked/playlists and we cast to these shapes.',
        additionalProperties: false,
    })

const page = <T extends z.ZodType>(item: T) => ({
    items: z.array(item),
    total: z.number(),
    limit: z.number(),
    offset: z.number(),
})

const LikedTracksResponseSchema = z
    .object(page(LikedTrackItemSchema))
    .openapi('LikedTracksResponse', { additionalProperties: false })

const PlaylistItemSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        tracks: z.object({ total: z.number() }),
    })
    .openapi('PlaylistItem', { additionalProperties: false })

const PlaylistsResponseSchema = z
    .object(page(PlaylistItemSchema))
    .openapi('PlaylistsResponse', { additionalProperties: false })

const RecentTrackSchema = z
    .object({
        id: z.string().nullable().openapi({
            description:
                "Spotify's track id, for an open.spotify.com/track/ link; null for a local file",
        }),
        title: z.string(),
        artists: z.array(z.string()),
        album: z.string().nullable(),
        albumId: z.string().nullable().openapi({
            description:
                "Spotify's id for the album, to match one in the library; null when it has none",
        }),
        playedAt: z.string().openapi({ format: 'date-time' }),
    })
    .openapi('RecentTrack', { additionalProperties: false })

const RecentlyPlayedResponseSchema = z
    .object({ items: z.array(RecentTrackSchema) })
    .openapi('RecentlyPlayedResponse', { additionalProperties: false })

const RecentQuery = z.object({
    limit: z.number().int().min(1).max(50).optional(),
})

const PageQuery = z.object({
    limit: z.number().optional(),
    offset: z.number().optional(),
})

const tags = ['Spotify']
const security = [{ api_key: [] }]
/** What the routes that call Spotify can answer besides 200. */
const upstream = {
    502: 'Spotify failed or could not be reached',
    503: 'Spotify is not configured',
}

/** The adapter is loaded on use, so a server without Spotify still starts. */
const adapter = () => import('../../adapters/spotify/spotify-adapter')

type SpotifyAdapter = Awaited<ReturnType<typeof adapter>>

/**
 * Call Spotify through the adapter, translating its failures: not configured
 * → 503, anything from Spotify (or no answer at all) → 502, logged. Spotify's
 * error body is not passed on.
 */
async function fromSpotify<T>(
    what: string,
    run: (spotify: SpotifyAdapter) => Promise<T>,
): Promise<T> {
    const spotify = await adapter()
    try {
        return await run(spotify)
    } catch (err) {
        if (err instanceof spotify.SpotifyNotConfiguredError) {
            throw httpError(503, 'Spotify not configured')
        }
        if (err instanceof spotify.SpotifyRequestError) {
            logger.warn(`spotify: ${what} failed`, err)
            throw httpError(502, `Spotify failed (${err.spotifyStatus})`)
        }
        // fetch throws a TypeError when the network fails; anything else is
        // ours, and stays a 500.
        if (err instanceof TypeError) {
            logger.warn(`spotify: ${what} unreachable`, err)
            throw httpError(502, 'Spotify could not be reached')
        }
        throw err
    }
}

export const spotifyRoutes: ZodRoute[] = [
    defineRoute({
        method: 'get',
        path: '/api/spotify/now-playing',
        operationId: 'NowPlaying',
        tags,
        security,
        success: {
            status: 200,
            description: 'Current playback state',
            schema: PlaybackStateSchema,
        },
        handler: async () => getPlayback(),
    }),
    defineRoute({
        method: 'get',
        path: '/api/spotify/recent',
        operationId: 'Recent',
        tags,
        security,
        query: RecentQuery,
        success: {
            status: 200,
            description:
                'The tracks played most recently, newest first: id, title, artists, album and when it played (#258)',
            schema: RecentlyPlayedResponseSchema,
        },
        errors: upstream,
        handler: async ({ query }) =>
            fromSpotify('recently-played', async (spotify) => ({
                items: await spotify.getRecentlyPlayed(query.limit ?? 5),
            })),
    }),
    defineRoute({
        method: 'get',
        path: '/api/spotify/liked',
        operationId: 'Liked',
        tags,
        security,
        query: PageQuery,
        success: {
            status: 200,
            description: 'Currently liked tracks (Spotify)',
            schema: LikedTracksResponseSchema,
        },
        errors: upstream,
        handler: async ({ query }) =>
            fromSpotify('liked tracks', (spotify) =>
                spotify.getLikedTracks(query.limit ?? 20, query.offset ?? 0),
            ),
    }),
    defineRoute({
        method: 'get',
        path: '/api/spotify/playlists',
        operationId: 'Playlists',
        tags,
        security,
        query: PageQuery,
        success: {
            status: 200,
            description: 'User playlists (Spotify)',
            schema: PlaylistsResponseSchema,
        },
        errors: upstream,
        handler: async ({ query }) =>
            fromSpotify('playlists', (spotify) =>
                spotify.getPlaylists(query.limit ?? 20, query.offset ?? 0),
            ),
    }),
]
