// The Series kind's Zod shapes (#274): the tool inputs and the published
// resource. New in the contract, so the REST bodies and query are the
// factory's defaults: the tool inputs made strict, the filter plus paging.

import { z } from 'zod'
import '../../openapi/extend'
import { ShownRatingSchema } from '../../tools/db/rating'

/** The work kinds a series may be of, by their registered names. */
export const SeriesKindEnum = z.enum(['book', 'movie', 'videogame'])

export const CreateSeriesInput = {
    kind: SeriesKindEnum.describe(
        'What the series is of. Its entries must be of this kind, and it never changes',
    ),
    title: z.string().describe('Series title, unique within its kind'),
    description: z.string().optional().describe('Series description'),
}

export const UpdateSeriesInput = {
    title: z
        .string()
        .optional()
        .describe('Series title, unique within its kind'),
    description: z
        .string()
        .nullable()
        .optional()
        .describe('Series description. Null clears it'),
}

/** Without `limit`/`offset`: the factory adds them. */
export const SeriesFilterInput = {
    kind: SeriesKindEnum.optional().describe('Only series of this kind'),
    search: z.string().optional().describe('Search in title and description'),
}

/**
 * A series as the API publishes it. Its entries are the kind's own list,
 * filtered by `seriesId`: `GET /api/books?seriesId=3`, in series order.
 */
export const SeriesSchema = z
    .object({
        id: z.number(),
        kind: SeriesKindEnum,
        title: z.string(),
        description: z.string().optional(),
        rating: ShownRatingSchema.describe(
            'The newest rating given in its reviews',
        ),
        review: z
            .string()
            .nullable()
            .describe('The newest text written in its reviews'),
        ratedAt: z.string().nullable().describe('When that rating was given'),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .openapi('Series', {
        description:
            "A kind's entries grouped and ordered, reviewable as a whole. Its entries name it (`seriesId`).",
        additionalProperties: false,
    })
