// The review routes (#238). A kind's own (`GET`/`POST /api/{kind}/{id}/reviews`)
// come from `subjectReviewRoutes`, which the kind factory calls for every
// kind, so a new kind has them with no code of its own. A review, once made,
// is addressed by its id alone: `reviewRoutes`.

import { z } from 'zod'
import { servicesOf } from '../http/services'
import { defineRoute, type ZodRoute } from '../http/zod-route'
import {
    AddReviewRequestSchema,
    ListReviewsQuerySchema,
    ListReviewsResponseSchema,
    ReviewSchema,
    UpdateReviewRequestSchema,
} from './definition'

const tags = ['Reviews']
const read = [{ api_key: [] }]
const write = [{ jwt: ['admin'] }]

/** The URL segment the shared review routes claim under `/api`. */
export const REVIEWS_SEGMENT = 'reviews'

export interface ReviewedKind {
    /** The kind's name, as a review's `subject`: "book". */
    name: string
    /** The kind's URL segment: "books". */
    segment: string
    /** The kind's type name, for operation ids: "Book". */
    typeName: string
    /** For people: "Book". */
    label: string
}

/** `GET` and `POST /api/{segment}/{id}/reviews` for one kind. */
export function subjectReviewRoutes(kind: ReviewedKind): ZodRoute[] {
    const path = `/api/${kind.segment}/{id}/reviews`
    const params = z.object({ id: z.number().describe(`${kind.label} ID`) })
    const notFound = { 404: `${kind.label} not found` }
    return [
        defineRoute({
            method: 'get',
            path,
            operationId: `List${kind.typeName}Reviews`,
            summary: `${kind.label} reviews, newest first`,
            tags,
            security: read,
            params,
            query: ListReviewsQuerySchema,
            success: {
                status: 200,
                description: 'Reviews retrieved successfully',
                schema: ListReviewsResponseSchema,
            },
            errors: notFound,
            handler: ({ req, params, query }) =>
                servicesOf(req).reviews.list(kind.name, params.id, query),
        }),
        defineRoute({
            method: 'post',
            path,
            operationId: `Add${kind.typeName}Review`,
            summary: `Add a review of this ${kind.label.toLowerCase()}`,
            description:
                'Adds a review; earlier ones are kept. The resource shows the newest rating given and the newest text.',
            tags,
            security: write,
            params,
            body: { schema: AddReviewRequestSchema },
            success: {
                status: 201,
                description: 'Review added',
                schema: ReviewSchema,
            },
            errors: notFound,
            handler: ({ req, params, body }) =>
                servicesOf(req).reviews.add(kind.name, params.id, body),
        }),
    ]
}

const reviewParams = z.object({ reviewId: z.number().describe('Review ID') })
const reviewNotFound = { 404: 'Review not found' }

/** `PATCH` and `DELETE /api/reviews/{reviewId}`. */
export const reviewRoutes: ZodRoute[] = [
    defineRoute({
        method: 'patch',
        path: `/api/${REVIEWS_SEGMENT}/{reviewId}`,
        operationId: 'UpdateReview',
        summary: 'Edit a review',
        description:
            'Only the fields given change. A review must keep a rating or some text; delete it instead.',
        tags,
        security: write,
        params: reviewParams,
        body: { schema: UpdateReviewRequestSchema },
        success: {
            status: 200,
            description: 'Review updated',
            schema: ReviewSchema,
        },
        errors: reviewNotFound,
        handler: ({ req, params, body }) =>
            servicesOf(req).reviews.update(params.reviewId, body),
    }),
    defineRoute({
        method: 'delete',
        path: `/api/${REVIEWS_SEGMENT}/{reviewId}`,
        operationId: 'DeleteReview',
        summary: 'Delete a review',
        tags,
        security: write,
        params: reviewParams,
        success: {
            status: 200,
            description: 'Review deleted',
            schema: z.object({ success: z.boolean() }),
        },
        errors: reviewNotFound,
        handler: async ({ req, params }) => {
            await servicesOf(req).reviews.remove(params.reviewId)
            return { success: true }
        },
    }),
]
