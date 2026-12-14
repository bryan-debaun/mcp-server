// The catalog suggestion and lookup routes (#285), two per kind:
//   GET /api/{kind}/suggest?q=   candidates while someone types a title
//   GET /api/{kind}/lookup?...   one work as a draft of the kind's create input
// Admin only, so the public can't spend the catalogs' quotas. They must be
// mounted before the kinds' own routes, whose `/{id}` would claim "suggest".

import { z } from 'zod'
import { ValidationError } from '../domain/errors'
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
    /** The query parameters naming the work. With several, exactly one is given. */
    ids: { name: string; description: string }[]
    draft: z.ZodType
    operation: string
}): ZodRoute[] {
    const unavailable = `${spec.source} is unavailable or not configured`
    const several = spec.ids.length > 1
    const names = spec.ids.map((p) => p.name)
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
            query: z.object(
                Object.fromEntries(
                    spec.ids.map(({ name, description }) => [
                        name,
                        several
                            ? z
                                  .string()
                                  .optional()
                                  .describe(
                                      `${description}. Give exactly one of ${names.join(', ')}`,
                                  )
                            : z.string().describe(description),
                    ]),
                ),
            ),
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
            handler: async ({ req, query }) => {
                const given = names.filter(
                    (name) =>
                        (query as Record<string, string | undefined>)[name] !==
                        undefined,
                )
                if (given.length !== 1) {
                    throw new ValidationError(
                        `Invalid query: give exactly one of ${names.join(', ')}`,
                    )
                }
                return servicesOf(req).catalog.lookup(
                    spec.kind,
                    (query as Record<string, string>)[given[0]],
                ) as Promise<z.input<typeof spec.draft>>
            },
        }),
    ]
}

export const catalogLookupRoutes: ZodRoute[] = [
    ...lookupRoutes({
        kind: 'book',
        segment: 'books',
        noun: 'Book',
        source: 'Open Library',
        ids: [
            {
                name: 'isbn',
                description: 'ISBN-10 or ISBN-13; hyphens and spaces allowed',
            },
        ],
        draft: BookDraftSchema,
        operation: 'Books',
    }),
    ...lookupRoutes({
        kind: 'movie',
        segment: 'movies',
        noun: 'Movie',
        source: 'TMDB',
        ids: [{ name: 'tmdbId', description: 'TMDB movie id' }],
        draft: MovieDraftSchema,
        operation: 'Movies',
    }),
    ...lookupRoutes({
        kind: 'videogame',
        segment: 'videogames',
        noun: 'Video game',
        source: 'IGDB',
        ids: [{ name: 'igdbId', description: 'IGDB game id' }],
        draft: VideoGameDraftSchema,
        operation: 'VideoGames',
    }),
    ...lookupRoutes({
        kind: 'album',
        segment: 'albums',
        noun: 'Album',
        source: 'MusicBrainz',
        ids: [
            {
                name: 'musicbrainzId',
                description: 'MusicBrainz release-group id',
            },
            {
                name: 'upc',
                description:
                    'Barcode: a UPC-A (12 digits) or EAN-13 (13 digits), matched to its release group',
            },
            {
                name: 'spotifyId',
                description:
                    'Spotify album id, URI or link, matched to its release group by barcode',
            },
        ],
        draft: AlbumDraftSchema,
        operation: 'Albums',
    }),
]
