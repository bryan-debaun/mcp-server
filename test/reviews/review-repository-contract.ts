import { beforeEach, describe, expect, it } from 'vitest'
import { NotFoundError, ValidationError } from '../../src/domain/errors'
import type { Rating } from '../../src/domain/rating'
import {
    EMPTY_REVIEW_MESSAGE,
    type ReviewContent,
    type ReviewRepository,
    type ReviewSubject,
} from '../../src/domain/review'
import { workKind } from '../../src/domain/work-kind'

/**
 * What every `ReviewRepository` must do (#238). The unit suite runs it
 * against the in-memory adapter; the db-integration job against Postgres.
 */
export interface ReviewContractFixture {
    repo: ReviewRepository
    /** Two subjects that exist, of different kinds where the store allows. */
    subjects: [ReviewSubject, ReviewSubject]
    /** A subject whose kind is registered but whose id has no row. */
    missing: ReviewSubject
    /** A review id no row has. */
    missingReviewId: number
}

const page = { limit: 50, offset: 0 }

function content(
    rating: number | null,
    body: string | null,
    reviewedAt: string,
): ReviewContent {
    return {
        rating: rating as Rating | null,
        body,
        reviewedAt: new Date(reviewedAt),
    }
}

export function reviewRepositoryContract(
    name: string,
    setUp: () => Promise<ReviewContractFixture>,
): void {
    describe(`${name}: ReviewRepository contract`, () => {
        let f: ReviewContractFixture

        beforeEach(async () => {
            f = await setUp()
        })

        it('adds a review and lists it under its subject', async () => {
            const [book] = f.subjects
            const added = await f.repo.add(
                book,
                content(8, 'Good', '2026-01-02T00:00:00Z'),
            )
            expect(added).toMatchObject({
                subject: book,
                rating: 8,
                body: 'Good',
                reviewedAt: new Date('2026-01-02T00:00:00Z'),
            })
            expect(added.id).toEqual(expect.any(Number))
            expect(added.createdAt).toBeInstanceOf(Date)
            expect(await f.repo.list(book, page)).toEqual([added])
        })

        it('keeps every review, newest first, the id breaking ties', async () => {
            const [book] = f.subjects
            const first = await f.repo.add(
                book,
                content(6, null, '2020-01-01T00:00:00Z'),
            )
            const latest = await f.repo.add(
                book,
                content(null, 'Halfway again', '2026-06-01T00:00:00Z'),
            )
            const sameDay = await f.repo.add(
                book,
                content(9, null, '2026-06-01T00:00:00Z'),
            )
            // A backdated review sorts by when it was formed, not added.
            const backdated = await f.repo.add(
                book,
                content(4, null, '2015-01-01T00:00:00Z'),
            )
            const ids = (await f.repo.list(book, page)).map((r) => r.id)
            expect(ids).toEqual([sameDay.id, latest.id, first.id, backdated.id])
            const second = await f.repo.list(book, { limit: 2, offset: 1 })
            expect(second.map((r) => r.id)).toEqual([latest.id, first.id])
        })

        it("keeps subjects' reviews apart", async () => {
            const [a, b] = f.subjects
            await f.repo.add(a, content(5, null, '2026-01-01T00:00:00Z'))
            const theirs = await f.repo.add(
                b,
                content(null, 'Prolific', '2026-01-01T00:00:00Z'),
            )
            expect(await f.repo.list(b, page)).toEqual([theirs])
        })

        it('edits only the fields given, and keeps a rating or text', async () => {
            const [book] = f.subjects
            const added = await f.repo.add(
                book,
                content(7, 'Fine', '2026-01-01T00:00:00Z'),
            )
            const edited = await f.repo.update(added.id, { rating: 9 })
            expect(edited).toMatchObject({
                id: added.id,
                subject: book,
                rating: 9,
                body: 'Fine',
                reviewedAt: added.reviewedAt,
            })
            const cleared = await f.repo.update(added.id, { body: null })
            expect(cleared.body).toBeNull()
            await expect(
                f.repo.update(added.id, { rating: null }),
            ).rejects.toThrow(new ValidationError(EMPTY_REVIEW_MESSAGE))
            expect((await f.repo.list(book, page))[0].rating).toBe(9)
        })

        it('deletes a review, returning it', async () => {
            const [book] = f.subjects
            const added = await f.repo.add(
                book,
                content(3, null, '2026-01-01T00:00:00Z'),
            )
            expect(await f.repo.delete(added.id)).toEqual(
                expect.objectContaining({ id: added.id, subject: book }),
            )
            expect(await f.repo.list(book, page)).toEqual([])
        })

        it('reports a missing subject or review as not found', async () => {
            await expect(
                f.repo.add(f.missing, content(5, null, '2026-01-01T00:00:00Z')),
            ).rejects.toThrow(NotFoundError)
            await expect(f.repo.list(f.missing, page)).rejects.toThrow(
                NotFoundError,
            )
            const missing = new NotFoundError('Review', f.missingReviewId)
            await expect(
                f.repo.update(f.missingReviewId, { rating: 5 }),
            ).rejects.toThrow(missing)
            await expect(f.repo.delete(f.missingReviewId)).rejects.toThrow(
                missing,
            )
        })
    })
}

export const asSubject = (kind: string, id: number): ReviewSubject => ({
    kind: workKind(kind),
    id,
})
