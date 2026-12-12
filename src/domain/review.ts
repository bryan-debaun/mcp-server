// `Review`: a dated opinion of something in the catalog: a rating, some words,
// or both (ADR 0011, #238). Anything a kind registers can be reviewed, works
// and creators alike, and reviews accumulate: a re-read adds one rather than
// overwriting the last.
//
// What a kind shows as its `rating`, `review` and `ratedAt` comes from its
// reviews: see `shownReview`. "Newest" is the latest `reviewedAt`, the
// highest id breaking a tie.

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

/** What an item shows of its reviews, as its `rating`, `review`, `ratedAt`. */
export interface ShownReview {
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
}

/**
 * From an item's reviews, newest first: the rating of the newest review that
 * has one, dated by that review, and the text of the newest that has text.
 * A later note with no rating doesn't hide the last rating given.
 */
export function shownReview(
    reviews: readonly {
        rating: number | null
        body: string | null
        reviewedAt: Date
    }[],
): ShownReview {
    const rated = reviews.find((review) => review.rating !== null)
    const written = reviews.find((review) => review.body !== null)
    return {
        rating: (rated?.rating ?? null) as Rating | null,
        review: written?.body ?? null,
        ratedAt: rated?.reviewedAt ?? null,
    }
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
