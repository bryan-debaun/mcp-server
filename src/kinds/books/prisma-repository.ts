// BookRepository backed by Prisma. Prisma's types and error codes stay in this
// file: callers see domain types and domain errors only (ADR 0011).
//
// Writes go to both shapes and reads come from the new one (#232): see
// `../prisma-works`. A book's authors are `BookAuthor` rows in the old shape
// and `Contribution`s in the new, where an author's creator id is its own id.

import type { PrismaClientSource } from '../prisma-support'
import { sharedPrismaClient } from '../prisma-support'
import {
    createPrismaWorkRepository,
    workReviewTargets,
    workWhere,
} from '../prisma-works'
import type {
    Book,
    BookDraft,
    BookFilter,
    BookPatch,
    BookRepository,
} from './domain'

/** The Prisma models this kind owns: the book, and its links to authors. */
export const BOOK_MODEL = 'book'
export const BOOK_AUTHOR_MODEL = 'bookAuthor'

/** Where the review adapter files a book's reviews (#238). */
export const bookReviewTargets = () => workReviewTargets(BOOK_MODEL, 'Book')

const AUTHOR = 'AUTHOR'

export function createPrismaBookRepository(
    client: PrismaClientSource = sharedPrismaClient,
): BookRepository {
    return createPrismaWorkRepository<Book, BookDraft, BookPatch, BookFilter>(
        {
            model: BOOK_MODEL,
            models: [BOOK_AUTHOR_MODEL],
            kind: 'BOOK',
            releasedField: 'publishedAt',
            entity: 'Book',
            conflict: 'ISBN already exists',
            missingReference: 'Invalid authorIds: an author does not exist',
            workInclude: {
                contributions: {
                    where: { role: AUTHOR },
                    orderBy: { creatorId: 'asc' },
                    include: { creator: { select: { id: true, name: true } } },
                },
            },
            toView: (row, work): Book => ({
                id: row.id,
                title: work.title,
                description: work.description,
                isbn: row.isbn ?? null,
                publishedAt: work.released,
                status: work.status,
                rating: work.rating,
                review: work.review,
                ratedAt: work.ratedAt,
                seriesId: work.seriesId,
                seriesPosition: work.seriesPosition,
                createdAt: work.createdAt,
                updatedAt: work.updatedAt,
                authors: row.work.contributions.map((c: any) => ({
                    id: c.creator.id,
                    name: c.creator.name,
                })),
            }),
            where: (filter: BookFilter) => ({
                work: {
                    ...workWhere(filter),
                    ...(filter.authorId !== undefined && {
                        contributions: {
                            some: { creatorId: filter.authorId, role: AUTHOR },
                        },
                    }),
                },
            }),
            detailData: ({ authorIds, ...fields }, creating) => ({
                ...fields,
                ...(authorIds !== undefined && {
                    authors: {
                        // Replace the set in the same statement.
                        ...(!creating && { deleteMany: {} }),
                        create: authorIds.map((authorId: number) => ({
                            authorId,
                        })),
                    },
                }),
            }),
            async writeRelations(tx, workId, { authorIds }, creating) {
                if (authorIds === undefined) return
                if (!creating) {
                    await tx.contribution.deleteMany({
                        where: { workId, role: AUTHOR },
                    })
                }
                await tx.contribution.createMany({
                    data: authorIds.map((creatorId: number) => ({
                        workId,
                        creatorId,
                        role: AUTHOR,
                    })),
                })
            },
        },
        client,
    )
}
