// `Rating`: my score for something, a whole number from 1 to 10 (ADR 0011).
// The bounds live here once; the Zod schemas and the database read them.

import { ValidationError } from './errors'

export const RATING_MIN = 1
export const RATING_MAX = 10

export const INVALID_RATING_MESSAGE = `Invalid rating: must be a whole number from ${RATING_MIN} to ${RATING_MAX}`

declare const ratingBrand: unique symbol
/** A number known to be a valid rating. Make one with `toRating`. */
export type Rating = number & { readonly [ratingBrand]: true }

export function isRating(value: unknown): value is Rating {
    return (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= RATING_MIN &&
        value <= RATING_MAX
    )
}

/** Accept a rating or throw a `ValidationError`. */
export function toRating(value: unknown): Rating {
    if (!isRating(value)) throw new ValidationError(INVALID_RATING_MESSAGE)
    return value
}

/**
 * The fields a rating change writes. Setting a score stamps `ratedAt`;
 * clearing it (null) clears `ratedAt` too; undefined leaves both alone.
 */
export function ratingChange(
    rating: number | null | undefined,
    now: Date,
): { rating?: Rating | null; ratedAt?: Date | null } {
    if (rating === undefined) return {}
    if (rating === null) return { rating: null, ratedAt: null }
    return { rating: toRating(rating), ratedAt: now }
}
