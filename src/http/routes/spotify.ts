// The Spotify routes, Zod-first (ADR 0010, #219). They replace both the TSOA
// `SpotifyController`, which only ever supplied the spec, and the hand-written
// handlers in `spotify-route.ts`, which were registered first and so served
// every request. The behaviour is the handlers'; the contract is the
// controller's, unchanged.

import { z } from 'zod'
import '../../openapi/extend'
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
                .object({ name: z.string().optional() })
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

const PageQuery = z.object({
    limit: z.number().optional(),
    offset: z.number().optional(),
})

const tags = ['Spotify']
const security = [{ api_key: [] }]
const adapterFailed = { 500: 'Spotify adapter not configured or failed' }

/** The adapter is loaded on use, so a server without Spotify still starts. */
const adapter = () => import('../../adapters/spotify/spotify-adapter')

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
        errors: adapterFailed,
        handler: async ({ query }) =>
            (await adapter()).getLikedTracks(
                query.limit ?? 20,
                query.offset ?? 0,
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
        errors: adapterFailed,
        handler: async ({ query }) =>
            (await adapter()).getPlaylists(
                query.limit ?? 20,
                query.offset ?? 0,
            ),
    }),
]
