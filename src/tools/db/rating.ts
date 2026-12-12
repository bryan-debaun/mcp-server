// My rating and review of a work, shared by every catalog kind that carries
// them (books, movies, video games). One definition, so a kind can't quietly
// lose the fields or the bounds again (#227). ADR 0011 moves these into a
// `Review` aggregate later; until then this is the single place they're defined.
import { z } from 'zod'

export const RATING_MIN = 1
export const RATING_MAX = 10

const ratingMessage = `Invalid rating: must be a whole number from ${RATING_MIN} to ${RATING_MAX}`

/**
 * A rating as accepted on input. The bound is a refinement, not `.int()` /
 * `.min()` / `.max()`, so it is enforced at runtime without changing the
 * published spec: there the type stays `number` and the range lives in the
 * description. Publishing `minimum`/`maximum` would make the oasdiff gate count
 * it as breaking and force a major client release for values the book tools
 * already rejected. The bounds go into the spec with ADR 0011's contract
 * change (#233), which is a major release anyway. ADR 0010 also makes number
 * type tightening a deliberate change of its own.
 */
const RatingInput = z
    .number()
    .refine((value) => ratingError(value) === undefined, {
        message: ratingMessage,
    })

/** Fields for a create input: set a rating and review, or leave them out. */
export const CreateRatingInputFields = {
    rating: RatingInput.optional().describe(
        `Your rating (${RATING_MIN}-${RATING_MAX}, whole numbers, optional)`,
    ),
    review: z.string().optional().describe('Your review text (optional)'),
}

/** Fields for an update input: as for create, and `null` clears them. */
export const UpdateRatingInputFields = {
    rating: RatingInput.nullable()
        .optional()
        .describe(
            `Your rating (${RATING_MIN}-${RATING_MAX}, whole numbers); null clears it`,
        ),
    review: z
        .string()
        .nullable()
        .optional()
        .describe('Your review text; null clears it'),
}

/**
 * Check a rating in a tool handler. Local callers (`callTool`, which the REST
 * layer uses) reach handlers without the MCP SDK's schema validation, so the
 * handler has to check the bounds itself. Returns an error message, or
 * undefined when the value is acceptable (including undefined and null).
 * The message starts with "Invalid " so `isValidationError` maps it to 400.
 */
export function ratingError(rating: unknown): string | undefined {
    if (rating === undefined || rating === null) return undefined
    if (
        typeof rating !== 'number' ||
        !Number.isInteger(rating) ||
        rating < RATING_MIN ||
        rating > RATING_MAX
    ) {
        return ratingMessage
    }
    return undefined
}

type RatingData = {
    rating?: number | null
    ratedAt?: Date | null
    review?: string | null
}

/**
 * The Prisma `data` fragment for a rating/review change. Setting a rating
 * stamps `ratedAt`; clearing it (null) clears `ratedAt` too. Fields left
 * undefined are left alone.
 */
export function ratingData(
    args: { rating?: number | null; review?: string | null },
    now: Date = new Date(),
): RatingData {
    const data: RatingData = {}
    if (args.rating === null) {
        data.rating = null
        data.ratedAt = null
    } else if (args.rating !== undefined) {
        data.rating = args.rating
        data.ratedAt = now
    }
    if (args.review !== undefined) data.review = args.review
    return data
}
