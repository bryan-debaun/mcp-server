// The review shapes, shared by the MCP tools and the REST routes (#238).
// New in the contract, so the rating's bounds are published, unlike the
// kinds' embedded `rating` (see `src/tools/db/rating.ts`).

import { z } from 'zod'
import '../openapi/extend'
import { RATING_MAX, RATING_MIN } from '../domain/rating'

const Rating = z.number().int().min(RATING_MIN).max(RATING_MAX)

/** Fields a review is written with, for the tools and the request bodies. */
export const ReviewInputFields = {
    rating: Rating.nullable()
        .optional()
        .describe(
            `Your rating, a whole number from ${RATING_MIN} to ${RATING_MAX}. Null clears it.`,
        ),
    body: z
        .string()
        .nullable()
        .optional()
        .describe('What you thought, in words. Null clears it.'),
    reviewedAt: z
        .string()
        .optional()
        .describe(
            'When you formed the opinion (ISO 8601). Defaults to now; set it to backdate one.',
        ),
}

export const LimitField = z
    .number()
    .optional()
    .describe('Maximum number of results (default 50)')
export const OffsetField = z
    .number()
    .optional()
    .describe('Number of results to skip (default 0)')

/** A review as published. */
export const ReviewSchema = z
    .object({
        id: z.number(),
        subject: z
            .string()
            .describe('The kind of thing reviewed: "book", "author", ...'),
        subjectId: z.number().describe("The reviewed thing's id"),
        rating: Rating.nullable(),
        body: z.string().nullable(),
        reviewedAt: z.string(),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .openapi('Review', {
        description:
            'A dated opinion of a work or a creator: a rating, some words, or both',
        additionalProperties: false,
    })

/** A page of a subject's reviews, newest first. */
export const ListReviewsResponseSchema = z
    .object({
        reviews: z.array(ReviewSchema),
        limit: z.number(),
        offset: z.number(),
    })
    .openapi('ListReviewsResponse', { additionalProperties: false })

/** `POST /api/{kind}/{id}/reviews` body. A rating, some text, or both. */
export const AddReviewRequestSchema = z
    .object(ReviewInputFields)
    .strict()
    .openapi('AddReviewRequest')

/** `PATCH /api/reviews/{reviewId}` body. Only the fields given change. */
export const UpdateReviewRequestSchema = z
    .object(ReviewInputFields)
    .strict()
    .openapi('UpdateReviewRequest')

export const ListReviewsQuerySchema = z.object({
    limit: LimitField,
    offset: OffsetField,
})
