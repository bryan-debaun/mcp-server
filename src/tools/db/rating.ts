// A rating as every catalog kind publishes it, on input and output, and the
// `minRating` filter: a whole number from 1 to 10 (#227). One definition, so
// a kind can't quietly lose the fields or the bounds. The bounds come from
// the domain (#228), so Zod, the use cases and the `Rating` value object
// can't disagree, and they are in the spec as `integer`, `minimum` and
// `maximum` since the contract change (#233).
import { z } from 'zod'
import {
    INVALID_RATING_MESSAGE,
    RATING_MAX,
    RATING_MIN,
} from '../../domain/rating'

export { RATING_MAX, RATING_MIN }

const bounded = { message: INVALID_RATING_MESSAGE }

/** A rating: a whole number from 1 to 10. */
export const RatingSchema = z
    .number()
    .int(bounded)
    .min(RATING_MIN, bounded)
    .max(RATING_MAX, bounded)

const WHOLE = `a whole number from ${RATING_MIN} to ${RATING_MAX}`

/** Fields for a create input: set a rating and review, or leave them out. */
export const CreateRatingInputFields = {
    rating: RatingSchema.optional().describe(`Your rating, ${WHOLE}`),
    review: z.string().optional().describe('Your review text'),
}

/** Fields for an update input: as for create, and `null` clears them. */
export const UpdateRatingInputFields = {
    rating: RatingSchema.nullable()
        .optional()
        .describe(`Your rating, ${WHOLE}. \`null\` clears it`),
    review: z
        .string()
        .nullable()
        .optional()
        .describe('Your review text. `null` clears it'),
}

/** The `minRating` filter: works whose newest rating is at least this. */
export const MinRatingField = RatingSchema.optional().describe(
    `Only those whose newest rating is at least this (${WHOLE})`,
)

/** A rating as shown on a work or creator: the newest one in its reviews. */
export const ShownRatingSchema = RatingSchema.nullable()
