import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/domain/errors'
import {
    isRating,
    RATING_MAX,
    RATING_MIN,
    ratingChange,
    toRating,
} from '../../src/domain/rating'

describe('Rating value object', () => {
    it('accepts whole numbers from 1 to 10 only', () => {
        expect([RATING_MIN, RATING_MAX]).toEqual([1, 10])
        for (const ok of [1, 6, 10]) expect(isRating(ok)).toBe(true)
        for (const bad of [0, 11, 2.5, Number.NaN, '7', null]) {
            expect(isRating(bad)).toBe(false)
        }
        expect(() => toRating(11)).toThrow(ValidationError)
    })

    it('stamps ratedAt when set, clears it when cleared, leaves it when absent', () => {
        const now = new Date('2026-12-12T00:00:00Z')
        expect(ratingChange(8, now)).toEqual({ rating: 8, ratedAt: now })
        expect(ratingChange(null, now)).toEqual({ rating: null, ratedAt: null })
        expect(ratingChange(undefined, now)).toEqual({})
        expect(() => ratingChange(0, now)).toThrow(/Invalid rating/)
    })
})
