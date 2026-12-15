// The Movie kind's Zod shapes: the tool inputs, the published resource, and
// the REST request shapes (ADR 0011, #229).
//
// The REST shapes are spelled out rather than derived from the tool inputs
// because they reproduce what TSOA published for `MoviesController` (#219),
// with `status` as a plain string. The contract change (#233) published the
// rating's bounds and made the PUT body's `id` optional and deprecated.

import { z } from 'zod'
import '../../openapi/extend'
import { ITEM_STATUSES } from '../../domain/item-status'
import {
    CreateRatingInputFields,
    MinRatingField,
    ShownRatingSchema,
    UpdateRatingInputFields,
} from '../../tools/db/rating'
import {
    CreatePlacementFields,
    PlacementFilterFields,
    PlacementResourceFields,
    UpdatePlacementFields,
} from '../series-placement'
import { deprecatedBodyId } from '../tsoa-contract'

const StatusEnum = z.enum(ITEM_STATUSES)

// ---------------------------------------------------------------------------
// MCP tool inputs
// ---------------------------------------------------------------------------

export const CreateMovieInput = {
    title: z.string().describe('Movie title'),
    status: StatusEnum.optional().describe(
        'Movie status (e.g., Not started, In progress, Completed)',
    ),
    description: z.string().optional().describe('Movie description'),
    iasn: z.string().optional().describe('IASN (optional, must be unique)'),
    imdbId: z
        .string()
        .optional()
        .describe('IMDB ID (optional, must be unique)'),
    tmdbId: z
        .string()
        .optional()
        .describe('TMDB ID (optional, must be unique); lookup-title gives it'),
    releasedAt: z
        .string()
        .optional()
        .describe('Release date (ISO 8601 format)'),
    ...CreateRatingInputFields,
    ...CreatePlacementFields,
}

export const UpdateMovieInput = {
    title: z.string().optional().describe('Movie title'),
    status: StatusEnum.optional().describe(
        'Movie status (e.g., Not started, In progress, Completed)',
    ),
    description: z.string().optional().describe('Movie description'),
    iasn: z.string().optional().describe('IASN (must be unique)'),
    imdbId: z.string().optional().describe('IMDB ID (must be unique)'),
    tmdbId: z.string().optional().describe('TMDB ID (must be unique)'),
    releasedAt: z
        .string()
        .optional()
        .describe('Release date (ISO 8601 format)'),
    ...UpdateRatingInputFields,
    ...UpdatePlacementFields,
}

export const MovieFilterInput = {
    minRating: MinRatingField,
    search: z.string().optional().describe('Search in title and description'),
    status: StatusEnum.optional().describe('Filter by status'),
    ...PlacementFilterFields,
}

// ---------------------------------------------------------------------------
// The published resource
// ---------------------------------------------------------------------------

/**
 * A movie as the API publishes it. Non-strict, so response validation
 * tolerates `statusLabel`; `additionalProperties: false` keeps the published
 * component as it was.
 */
export const MovieSchema = z
    .object({
        id: z.number(),
        title: z.string(),
        status: z.string(),
        description: z.string().optional(),
        iasn: z.string().optional(),
        imdbId: z.string().optional(),
        tmdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
        // The newest rating and text in its reviews (#238)
        rating: ShownRatingSchema.optional(),
        review: z.string().nullable().optional(),
        ratedAt: z.string().nullable().optional(),
        ...PlacementResourceFields,
    })
    .openapi('Movie', { additionalProperties: false })

// ---------------------------------------------------------------------------
// REST request shapes, as TSOA published them
// ---------------------------------------------------------------------------

/** `POST /api/movies`. `status` is any string; unrecognised ones are ignored. */
export const CreateMovieRequestSchema = z
    .object({
        title: z.string(),
        description: z.string().optional(),
        iasn: z.string().optional(),
        imdbId: z.string().optional(),
        tmdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        status: z.string().optional(),
        ...CreateRatingInputFields,
        ...CreatePlacementFields,
    })
    .strict()
    .openapi('CreateMovieRequest')

/** `PUT /api/movies/{id}`. The path decides which movie changes. */
export const UpdateMovieRequestSchema = z
    .object({
        id: deprecatedBodyId(),
        title: z.string().optional(),
        description: z.string().optional(),
        iasn: z.string().optional(),
        imdbId: z.string().optional(),
        tmdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        status: z.string().optional(),
        ...UpdateRatingInputFields,
        ...UpdatePlacementFields,
    })
    .strict()
    .openapi('UpdateMovieRequest')

/** `GET /api/movies`. */
export const ListMoviesQuerySchema = z.object({
    status: z.string().optional(),
    minRating: MinRatingField,
    search: z.string().optional(),
    ...PlacementFilterFields,
    limit: z.number().optional(),
    offset: z.number().optional(),
})
