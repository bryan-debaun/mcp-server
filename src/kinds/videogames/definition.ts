// The VideoGame kind's Zod shapes: the tool inputs, the published resource,
// and the REST request shapes (ADR 0011, #230).
//
// The REST shapes reproduce what TSOA published for `VideoGamesController`,
// with `status` and the `platform` filter as plain strings.
//
// A game's platforms are `platforms`. The singular `platform` was deprecated
// in 1.15 and removed in the contract change (#233, docs/api-deprecation.md);
// as a filter it stays.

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
import { PLATFORMS } from './domain'

const StatusEnum = z.enum(ITEM_STATUSES)
const PlatformEnum = z.enum(PLATFORMS)

/** The set of platforms a game is played on. */
const platformsInput = () =>
    z
        .array(PlatformEnum)
        .min(1)
        .describe('Platforms the game is played on (one or more)')

// ---------------------------------------------------------------------------
// MCP tool inputs
// ---------------------------------------------------------------------------

export const CreateVideoGameInput = {
    title: z.string().describe('Video game title'),
    platforms: platformsInput(),
    status: StatusEnum.optional().describe('Status'),
    description: z.string().optional().describe('Game description'),
    igdbId: z.string().optional().describe('IGDB ID (optional, unique)'),
    releasedAt: z.string().optional().describe('Release date (ISO 8601)'),
    ...CreateRatingInputFields,
    ...CreatePlacementFields,
}

export const UpdateVideoGameInput = {
    title: z.string().optional().describe('Video game title'),
    status: StatusEnum.optional().describe('Status'),
    description: z.string().optional().describe('Game description'),
    platforms: platformsInput()
        .optional()
        .describe('Replace the platforms the game is played on'),
    igdbId: z.string().optional().describe('IGDB ID (optional, unique)'),
    releasedAt: z.string().optional().describe('Release date (ISO 8601)'),
    ...UpdateRatingInputFields,
    ...UpdatePlacementFields,
}

export const VideoGameFilterInput = {
    platform: PlatformEnum.optional().describe('Filter by platform'),
    minRating: MinRatingField,
    search: z.string().optional().describe('Search in title and description'),
    ...PlacementFilterFields,
}

// ---------------------------------------------------------------------------
// The published resource
// ---------------------------------------------------------------------------

/**
 * A video game as the API publishes it. Non-strict, so response validation
 * tolerates `statusLabel`; `additionalProperties: false` keeps the published
 * component as it was.
 */
export const VideoGameSchema = z
    .object({
        id: z.number(),
        title: z.string(),
        status: z.string(),
        description: z.string().optional(),
        platforms: z.array(PlatformEnum).openapi({
            description:
                'Where the game is played, in PlayStation, Xbox, PC order; never empty.',
        }),
        igdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
        // The newest rating and text in its reviews (#238)
        rating: ShownRatingSchema.optional(),
        review: z.string().nullable().optional(),
        ratedAt: z.string().nullable().optional(),
        ...PlacementResourceFields,
    })
    .openapi('VideoGame', { additionalProperties: false })

// ---------------------------------------------------------------------------
// REST request shapes, as TSOA published them
// ---------------------------------------------------------------------------

/** `POST /api/videogames`. */
export const CreateVideoGameRequestSchema = z
    .object({
        title: z.string(),
        platforms: z.array(PlatformEnum).min(1).openapi({
            description: 'Where the game is played (one or more).',
        }),
        description: z.string().optional(),
        igdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        status: z.string().optional(),
        ...CreateRatingInputFields,
        ...CreatePlacementFields,
    })
    .strict()
    .openapi('CreateVideoGameRequest')

/** `PUT /api/videogames/{id}`. The path decides which game changes. */
export const UpdateVideoGameRequestSchema = z
    .object({
        id: deprecatedBodyId(),
        title: z.string().optional(),
        platforms: z.array(PlatformEnum).min(1).optional().openapi({
            description: 'Replaces the platforms the game is played on.',
        }),
        description: z.string().optional(),
        igdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        status: z.string().optional(),
        ...UpdateRatingInputFields,
        ...UpdatePlacementFields,
    })
    .strict()
    .openapi('UpdateVideoGameRequest')

/** `GET /api/videogames`. */
export const ListVideoGamesQuerySchema = z.object({
    platform: z.string().optional(),
    minRating: MinRatingField,
    search: z.string().optional(),
    ...PlacementFilterFields,
    limit: z.number().optional(),
    offset: z.number().optional(),
})
