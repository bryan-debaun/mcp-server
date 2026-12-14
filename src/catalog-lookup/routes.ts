// The catalog suggestion and lookup routes (#285), two per kind:
//   GET /api/{kind}/suggest?q=   candidates while someone types a title
//   GET /api/{kind}/lookup?...   one work as a draft of the kind's create input
// Admin only, so the public can't spend the catalogs' quotas. They must be
// mounted before the kinds' own routes, whose `/{id}` would claim "suggest".

import { z } from 'zod'
import { servicesOf } from '../http/services'
import { defineRoute, type ZodRoute } from '../http/zod-route'
import {
    AlbumDraftSchema,
    BookDraftSchema,
    MovieDraftSchema,
    SuggestionsResponseSchema,
    SuggestQuerySchema,
    VideoGameDraftSchema,
} from './definition'
import type { LookupKind } from './domain'

const security = [{ jwt: ['admin'] }]
const tags = ['CatalogLookups']

/** One kind's pair of routes. */
function lookupRoutes<K extends LookupKind>(spec: {
    kind: K
    segment: string
    noun: string
    source: string
    idParam: string
    idDescription: string
    draft: z.ZodType
    operation: string
}): ZodRoute[] {
    const unavailable = `${spec.source} is unavailable or not configured`
    return [
        defineRoute({
            method: 'get',
            path: `/api/${spec.segment}/suggest`,
            operationId: `Suggest${spec.operation}`,
            description: `${spec.noun} titles matching what has been typed, from ${spec.source} (admin only). Nothing is saved.`,
            tags,
            security,
            query: SuggestQuerySchema,
            success: {
                status: 200,
                description: 'Up to 8 candidates',
                schema: SuggestionsResponseSchema,
            },
            errors: { 400: 'Query too long', 503: unavailable },
            handler: async ({ req, query }) => ({
                suggestions: await servicesOf(req).catalog.suggest(
                    spec.kind,
                    query.q,
                ),
            }),
        }),
        defineRoute({
            method: 'get',
            path: `/api/${spec.segment}/lookup`,
            operationId: `Lookup${spec.operation}`,
            description: `One ${spec.noun.toLowerCase()} from ${spec.source}, as a draft to edit before creating it (admin only). Nothing is saved.`,
            tags,
            security,
            query: z.object({
                [spec.idParam]: z.string().describe(spec.idDescription),
            }),
            success: {
                status: 200,
                description: 'A draft',
                schema: spec.draft,
            },
            errors: {
                400: 'Invalid id',
                404: `No such ${spec.noun.toLowerCase()} at ${spec.source}`,
                503: unavailable,
            },
            handler: async ({ req, query }) =>
                servicesOf(req).catalog.lookup(
                    spec.kind,
                    (query as Record<string, string>)[spec.idParam],
                ) as Promise<z.input<typeof spec.draft>>,
        }),
    ]
}

export const catalogLookupRoutes: ZodRoute[] = [
    ...lookupRoutes({
        kind: 'book',
        segment: 'books',
        noun: 'Book',
        source: 'Open Library',
        idParam: 'isbn',
        idDescription: 'ISBN-10 or ISBN-13; hyphens and spaces allowed',
        draft: BookDraftSchema,
        operation: 'Books',
    }),
    ...lookupRoutes({
        kind: 'movie',
        segment: 'movies',
        noun: 'Movie',
        source: 'TMDB',
        idParam: 'tmdbId',
        idDescription: 'TMDB movie id',
        draft: MovieDraftSchema,
        operation: 'Movies',
    }),
    ...lookupRoutes({
        kind: 'videogame',
        segment: 'videogames',
        noun: 'Video game',
        source: 'IGDB',
        idParam: 'igdbId',
        idDescription: 'IGDB game id',
        draft: VideoGameDraftSchema,
        operation: 'VideoGames',
    }),
    ...lookupRoutes({
        kind: 'album',
        segment: 'albums',
        noun: 'Album',
        source: 'MusicBrainz',
        idParam: 'musicbrainzId',
        idDescription: 'MusicBrainz release-group id',
        draft: AlbumDraftSchema,
        operation: 'Albums',
    }),
]
