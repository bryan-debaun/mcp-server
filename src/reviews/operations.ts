// The review use cases, shared by the MCP tools and the REST routes (#238).
// Subjects are named as the API names them: a registered kind and its id.

import type { Clock } from '../domain/catalog-repository'
import { ValidationError } from '../domain/errors'
import {
    draftReview,
    type Review,
    type ReviewChanges,
    type ReviewRepository,
    type ReviewSubject,
} from '../domain/review'
import { workKind } from '../domain/work-kind'
import { parseDate } from '../kinds/input'

type Input = Record<string, unknown>

/** A review as the API publishes it. */
export interface ReviewResource {
    id: number
    subject: string
    subjectId: number
    rating: number | null
    body: string | null
    reviewedAt: string
    createdAt: string
    updatedAt: string
}

export interface ReviewPage {
    reviews: ReviewResource[]
    limit: number
    offset: number
}

export interface ReviewOperations {
    list(kind: string, id: number, input?: Input): Promise<ReviewPage>
    add(kind: string, id: number, input: Input): Promise<ReviewResource>
    update(reviewId: number, input: Input): Promise<ReviewResource>
    remove(reviewId: number): Promise<ReviewResource>
}

const DEFAULT_LIMIT = 50

export function toReviewResource(review: Review): ReviewResource {
    return {
        id: review.id,
        subject: review.subject.kind,
        subjectId: review.subject.id,
        rating: review.rating,
        body: review.body,
        reviewedAt: review.reviewedAt.toISOString(),
        createdAt: review.createdAt.toISOString(),
        updatedAt: review.updatedAt.toISOString(),
    }
}

/** Loose input → the domain's terms. Only present fields are copied. */
function changesFrom(input: Input): ReviewChanges {
    const changes: ReviewChanges = {}
    if (input.rating !== undefined) {
        changes.rating = input.rating as number | null
    }
    if (input.body !== undefined) changes.body = input.body as string | null
    const reviewedAt = parseDate('reviewedAt', input.reviewedAt)
    if (reviewedAt === null) {
        throw new ValidationError('Invalid reviewedAt: not a date')
    }
    if (reviewedAt !== undefined) changes.reviewedAt = reviewedAt
    return changes
}

/** `kinds`: the names of the registered kinds, every one reviewable. */
export function createReviewOperations(
    repository: ReviewRepository,
    clock: Clock,
    kinds: readonly string[],
): ReviewOperations {
    const subject = (kind: string, id: number): ReviewSubject => {
        if (!kinds.includes(kind)) {
            throw new ValidationError(
                `Invalid subject "${kind}": expected one of ${kinds.join(', ')}`,
            )
        }
        return { kind: workKind(kind), id }
    }

    return {
        async list(kind, id, input = {}) {
            const limit = (input.limit as number | undefined) ?? DEFAULT_LIMIT
            const offset = (input.offset as number | undefined) ?? 0
            const reviews = await repository.list(subject(kind, id), {
                limit,
                offset,
            })
            return { reviews: reviews.map(toReviewResource), limit, offset }
        },
        add: async (kind, id, input) =>
            toReviewResource(
                await repository.add(
                    subject(kind, id),
                    draftReview(changesFrom(input), clock()),
                ),
            ),
        update: async (reviewId, input) =>
            toReviewResource(
                await repository.update(reviewId, changesFrom(input)),
            ),
        remove: async (reviewId) =>
            toReviewResource(await repository.delete(reviewId)),
    }
}
