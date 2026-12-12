import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/domain/errors'
import { INVALID_RATING_MESSAGE, type Rating } from '../../src/domain/rating'
import {
    draftReview,
    EMPTY_REVIEW_MESSAGE,
    reviseReview,
    shownReview,
} from '../../src/domain/review'

const now = new Date('2026-12-12T12:00:00Z')
const earlier = new Date('2019-05-01T00:00:00Z')

describe('draftReview', () => {
    it('takes a rating, some text, or both', () => {
        expect(draftReview({ rating: 8 }, now)).toEqual({
            rating: 8,
            body: null,
            reviewedAt: now,
        })
        expect(draftReview({ body: 'Halfway: slow' }, now).body).toBe(
            'Halfway: slow',
        )
        expect(draftReview({ rating: 9, body: 'Better twice' }, now)).toEqual({
            rating: 9,
            body: 'Better twice',
            reviewedAt: now,
        })
    })

    it('refuses a review with neither', () => {
        expect(() => draftReview({}, now)).toThrow(
            new ValidationError(EMPTY_REVIEW_MESSAGE),
        )
        expect(() => draftReview({ rating: null, body: null }, now)).toThrow(
            ValidationError,
        )
    })

    it('counts blank text as none', () => {
        expect(() => draftReview({ body: '   ' }, now)).toThrow(
            EMPTY_REVIEW_MESSAGE,
        )
        expect(draftReview({ rating: 5, body: '' }, now).body).toBeNull()
    })

    it.each([0, 11, 7.5, -1])('refuses the rating %s', (rating) => {
        expect(() => draftReview({ rating }, now)).toThrow(
            new ValidationError(INVALID_RATING_MESSAGE),
        )
    })

    it('dates the review now unless told otherwise, to backdate one', () => {
        expect(draftReview({ rating: 3 }, now).reviewedAt).toBe(now)
        expect(
            draftReview({ rating: 3, reviewedAt: earlier }, now).reviewedAt,
        ).toBe(earlier)
    })
})

describe('reviseReview', () => {
    const current = {
        rating: 7 as Rating,
        body: 'Fine',
        reviewedAt: earlier,
    }

    it('changes only the fields given', () => {
        expect(reviseReview(current, { rating: 9 })).toEqual({
            ...current,
            rating: 9,
        })
        expect(reviseReview(current, { reviewedAt: now })).toEqual({
            ...current,
            reviewedAt: now,
        })
        expect(reviseReview(current, {})).toEqual(current)
    })

    it('clears the rating or the text with null, but not both', () => {
        expect(reviseReview(current, { rating: null }).rating).toBeNull()
        expect(reviseReview(current, { body: null }).body).toBeNull()
        expect(() =>
            reviseReview(current, { rating: null, body: null }),
        ).toThrow(EMPTY_REVIEW_MESSAGE)
        expect(() =>
            reviseReview({ ...current, body: null }, { rating: null }),
        ).toThrow(EMPTY_REVIEW_MESSAGE)
    })

    it('validates a new rating', () => {
        expect(() => reviseReview(current, { rating: 12 })).toThrow(
            INVALID_RATING_MESSAGE,
        )
    })
})

describe('shownReview (#238)', () => {
    const at = (iso: string) => new Date(iso)

    it('shows the newest rating, dated by its review, and the newest text', () => {
        expect(
            shownReview([
                {
                    rating: null,
                    body: 'Halfway again',
                    reviewedAt: at('2026-05-01'),
                },
                { rating: 9, body: null, reviewedAt: at('2026-03-01') },
                { rating: 6, body: 'First read', reviewedAt: at('2019-01-01') },
            ]),
        ).toEqual({
            rating: 9,
            ratedAt: at('2026-03-01'),
            review: 'Halfway again',
        })
    })

    it('shows the text of an older review when the newer ones have none', () => {
        expect(
            shownReview([
                { rating: 9, body: null, reviewedAt: at('2026-03-01') },
                { rating: 6, body: 'First read', reviewedAt: at('2019-01-01') },
            ]).review,
        ).toBe('First read')
    })

    it('shows nothing for no reviews, and no rating for notes only', () => {
        expect(shownReview([])).toEqual({
            rating: null,
            review: null,
            ratedAt: null,
        })
        expect(
            shownReview([
                { rating: null, body: 'n', reviewedAt: at('2026-01-01') },
            ]),
        ).toEqual({ rating: null, review: 'n', ratedAt: null })
    })
})
