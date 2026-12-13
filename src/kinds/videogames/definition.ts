// The VideoGame kind's Zod shapes: the tool inputs, the published resource,
// and the REST request shapes (ADR 0011, #230).
//
// The REST shapes reproduce what TSOA published for `VideoGamesController`,
// quirks included (`status` and `platform` as plain strings, an `id` required
// in the PUT body), so the contract doesn't move. Candidates for #233.

import { z } from 'zod'
import '../../openapi/extend'
import { ITEM_STATUSES } from '../../domain/item-status'
import {
    CreateRatingInputFields,
    UpdateRatingInputFields,
} from '../../tools/db/rating'
import {
    CreatePlacementFields,
    PlacementFilterFields,
    PlacementResourceFields,
    UpdatePlacementFields,
} from '../series-placement'
import {
    TsoaCreateRatingFields,
    TsoaUpdateRatingFields,
} from '../tsoa-contract'
import { PLATFORMS } from './domain'

const StatusEnum = z.enum(ITEM_STATUSES)
const PlatformEnum = z.enum(PLATFORMS)

// ---------------------------------------------------------------------------
// MCP tool inputs
// ---------------------------------------------------------------------------

export const CreateVideoGameInput = {
    title: z.string().describe('Video game title'),
    platform: PlatformEnum.describe('Platform (PlayStation, Xbox, PC)'),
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
    platform: PlatformEnum.optional().describe(
        'Platform (PlayStation, Xbox, PC)',
    ),
    igdbId: z.string().optional().describe('IGDB ID (optional, unique)'),
    releasedAt: z.string().optional().describe('Release date (ISO 8601)'),
    ...UpdateRatingInputFields,
    ...UpdatePlacementFields,
}

export const VideoGameFilterInput = {
    platform: PlatformEnum.optional().describe('Filter by platform'),
    minRating: z.number().optional().describe('Minimum average rating (1-10)'),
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
        platform: z.string(),
        igdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
        // Embedded rating fields
        rating: z.number().nullable().optional(),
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
        platform: z.string(),
        description: z.string().optional(),
        igdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        status: z.string().optional(),
        ...TsoaCreateRatingFields,
        ...CreatePlacementFields,
    })
    .strict()
    .openapi('CreateVideoGameRequest')

/**
 * `PUT /api/videogames/{id}`. The body's `id` is required, as TSOA published
 * it, but the path decides which game changes.
 */
export const UpdateVideoGameRequestSchema = z
    .object({
        id: z.number(),
        title: z.string().optional(),
        platform: z.string().optional(),
        description: z.string().optional(),
        igdbId: z.string().optional(),
        releasedAt: z.string().optional(),
        status: z.string().optional(),
        ...TsoaUpdateRatingFields,
        ...UpdatePlacementFields,
    })
    .strict()
    .openapi('UpdateVideoGameRequest')

/** `GET /api/videogames`. */
export const ListVideoGamesQuerySchema = z.object({
    platform: z.string().optional(),
    minRating: z.number().optional(),
    search: z.string().optional(),
    ...PlacementFilterFields,
    limit: z.number().optional(),
    offset: z.number().optional(),
})
