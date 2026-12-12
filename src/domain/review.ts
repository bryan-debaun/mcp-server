// `Review`: a dated opinion of something in the catalog: a rating, some words,
// or both (ADR 0011, #238). Anything a kind registers can be reviewed, works
// and creators alike, and reviews accumulate: a re-read adds one rather than
// overwriting the last.
//
// A kind's `rating`, `review` and `ratedAt` show its latest review, the one
// with the latest `reviewedAt` (the highest id breaking a tie).

import type { Page } from './catalog-repository'
import { ValidationError } from './errors'
import { type Rating, toRating } from './rating'
import type { WorkKind } from './work-kind'

/** What a review is of: a registered kind and that kind's public id. */
export interface ReviewSubject {
    kind: WorkKind
    id: number
}

/** What a review says, and when. */
export interface ReviewContent {
    rating: Rating | null
    body: string | null
    reviewedAt: Date
}

export interface Review extends ReviewContent {
    id: number
    subject: ReviewSubject
    createdAt: Date
    updatedAt: Date
}

/**
 * A change, as loose input gives it. Undefined leaves a field alone; null
 * clears the rating or the text.
 */
export interface ReviewChanges {
    rating?: number | null
    body?: string | null
    reviewedAt?: Date
}

export const EMPTY_REVIEW_MESSAGE =
    'Invalid review: give a rating, some text, or both'

/** Blank text is no text. */
function bodyOf(body: string | null | undefined): string | null {
    return body?.trim() ? body : null
}

function checked(content: ReviewContent): ReviewContent {
    if (content.rating === null && content.body === null) {
        throw new ValidationError(EMPTY_REVIEW_MESSAGE)
    }
    return content
}

/** A new review. `reviewedAt` defaults to now; set it to backdate one. */
export function draftReview(changes: ReviewChanges, now: Date): ReviewContent {
    return checked({
        rating: changes.rating == null ? null : toRating(changes.rating),
        body: bodyOf(changes.body),
        reviewedAt: changes.reviewedAt ?? now,
    })
}

/**
 * `current` with `changes` applied. A review left with neither a rating nor
 * text is refused: deleting it is a separate, deliberate act.
 */
export function reviseReview(
    current: ReviewContent,
    changes: ReviewChanges,
): ReviewContent {
    return checked({
        rating:
            changes.rating === undefined
                ? current.rating
                : changes.rating === null
                  ? null
                  : toRating(changes.rating),
        body: changes.body === undefined ? current.body : bodyOf(changes.body),
        reviewedAt: changes.reviewedAt ?? current.reviewedAt,
    })
}

/**
 * The reviews port. Implementations throw `NotFoundError` for a subject or a
 * review that doesn't exist, and apply `reviseReview` themselves on update, so
 * the rule holds against the stored review rather than a stale copy.
 */
export interface ReviewRepository {
    /** A subject's reviews, newest first (`reviewedAt`, then id). */
    list(subject: ReviewSubject, page: Page): Promise<Review[]>
    add(subject: ReviewSubject, content: ReviewContent): Promise<Review>
    update(id: number, changes: ReviewChanges): Promise<Review>
    delete(id: number): Promise<Review>
}
