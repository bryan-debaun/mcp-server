import { NotFoundError } from '../../src/domain/errors'
import { createMemoryReviewRepository } from '../../src/reviews/memory-repository'
import {
    asSubject,
    reviewRepositoryContract,
} from './review-repository-contract'

// Subjects exist when the check says so: here, book 1 and author 2.
const existing = new Set(['book:1', 'author:2'])

reviewRepositoryContract('memory', async () => ({
    repo: createMemoryReviewRepository(async ({ kind, id }) => {
        if (!existing.has(`${kind}:${id}`)) throw new NotFoundError(kind, id)
    }),
    subjects: [asSubject('book', 1), asSubject('author', 2)],
    missing: asSubject('book', 99),
    missingReviewId: 999,
}))
