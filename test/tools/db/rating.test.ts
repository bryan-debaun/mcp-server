import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
    CreateRatingInputFields,
    MinRatingField,
    RATING_MAX,
    RATING_MIN,
    RatingSchema,
    UpdateRatingInputFields,
} from '../../../src/tools/db/rating'

describe('rating helpers (#227)', () => {
    it('bounds a rating to whole numbers from 1 to 10', () => {
        expect([RATING_MIN, RATING_MAX]).toEqual([1, 10])
        for (const ok of [1, 5, 10]) {
            expect(RatingSchema.safeParse(ok).success).toBe(true)
        }
        for (const bad of [0, 11, -3, 2.5, Number.NaN, '7']) {
            const result = RatingSchema.safeParse(bad)
            expect(result.success).toBe(false)
            if (typeof bad === 'number' && !Number.isNaN(bad)) {
                expect(result.error?.issues[0].message).toMatch(
                    /^Invalid rating/,
                )
            }
        }
    })

    // In the spec since the contract change (#233), on input and output.
    it('publishes the bounds', () => {
        expect(z.toJSONSchema(RatingSchema)).toMatchObject({
            type: 'integer',
            minimum: 1,
            maximum: 10,
        })
        expect(z.toJSONSchema(MinRatingField)).toMatchObject({
            type: 'integer',
            minimum: 1,
            maximum: 10,
        })
    })

    it('rejects out-of-range and fractional ratings in the input schemas', () => {
        const create = z.object(CreateRatingInputFields)
        const update = z.object(UpdateRatingInputFields)

        expect(create.safeParse({ rating: 7 }).success).toBe(true)
        expect(create.safeParse({}).success).toBe(true)
        for (const rating of [0, 11, 2.5]) {
            expect(create.safeParse({ rating }).success).toBe(false)
            expect(update.safeParse({ rating }).success).toBe(false)
        }

        // Only an update can clear a rating or review.
        expect(create.safeParse({ rating: null }).success).toBe(false)
        expect(update.safeParse({ rating: null, review: null }).success).toBe(
            true,
        )
    })
})
