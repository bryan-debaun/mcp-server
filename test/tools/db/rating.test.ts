import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
    CreateRatingInputFields,
    RATING_MAX,
    RATING_MIN,
    ratingData,
    ratingError,
    UpdateRatingInputFields,
} from '../../../src/tools/db/rating'

describe('rating helpers (#227)', () => {
    it('bounds a rating to whole numbers from 1 to 10', () => {
        expect([RATING_MIN, RATING_MAX]).toEqual([1, 10])
        for (const ok of [1, 5, 10, undefined, null]) {
            expect(ratingError(ok)).toBeUndefined()
        }
        for (const bad of [0, 11, -3, 2.5, Number.NaN, '7']) {
            expect(ratingError(bad)).toMatch(/^Invalid rating/)
        }
    })

    it('stamps ratedAt when a rating is set', () => {
        const now = new Date('2026-12-12T00:00:00Z')
        expect(ratingData({ rating: 8, review: 'Good' }, now)).toEqual({
            rating: 8,
            ratedAt: now,
            review: 'Good',
        })
    })

    it('clears ratedAt with the rating, and leaves undefined fields alone', () => {
        expect(ratingData({ rating: null })).toEqual({
            rating: null,
            ratedAt: null,
        })
        expect(ratingData({ review: null })).toEqual({ review: null })
        expect(ratingData({})).toEqual({})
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
