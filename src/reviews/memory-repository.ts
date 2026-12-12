// An in-memory `ReviewRepository`, for tests that need no database. It holds
// to the same contract as the Prisma adapter (test/reviews/ runs both).
//
// It keeps reviews only. A kind's in-memory adapter stores its rating and
// review on the row, so the latest review showing through a kind's fields is
// the Prisma adapters' business, tested against Postgres.

import type { Clock, Page } from '../domain/catalog-repository'
import { NotFoundError } from '../domain/errors'
import {
    type Review,
    type ReviewChanges,
    type ReviewContent,
    type ReviewRepository,
    type ReviewSubject,
    reviseReview,
} from '../domain/review'

/** Throws `NotFoundError` unless the subject exists. */
export type SubjectCheck = (subject: ReviewSubject) => Promise<void>

/** Newest first: `reviewedAt`, then id. */
function newestFirst(a: Review, b: Review): number {
    return b.reviewedAt.getTime() - a.reviewedAt.getTime() || b.id - a.id
}

export function createMemoryReviewRepository(
    exists: SubjectCheck,
    clock: Clock = () => new Date(),
): ReviewRepository {
    const rows = new Map<number, Review>()
    let nextId = 1

    const find = (id: number): Review => {
        const row = rows.get(id)
        if (!row) throw new NotFoundError('Review', id)
        return row
    }
    const sameSubject = (a: ReviewSubject, b: ReviewSubject) =>
        a.kind === b.kind && a.id === b.id
    const copy = (review: Review): Review => ({
        ...review,
        subject: { ...review.subject },
    })

    return {
        async list(subject: ReviewSubject, page: Page) {
            await exists(subject)
            return [...rows.values()]
                .filter((review) => sameSubject(review.subject, subject))
                .sort(newestFirst)
                .slice(page.offset, page.offset + page.limit)
                .map(copy)
        },

        async add(subject: ReviewSubject, content: ReviewContent) {
            await exists(subject)
            const now = clock()
            const review: Review = {
                ...content,
                id: nextId++,
                subject: { ...subject },
                createdAt: now,
                updatedAt: now,
            }
            rows.set(review.id, review)
            return copy(review)
        },

        async update(id: number, changes: ReviewChanges) {
            const current = find(id)
            const revised: Review = {
                ...current,
                ...reviseReview(current, changes),
                updatedAt: clock(),
            }
            rows.set(id, revised)
            return copy(revised)
        },

        async delete(id: number) {
            const review = find(id)
            rows.delete(id)
            return copy(review)
        },
    }
}
