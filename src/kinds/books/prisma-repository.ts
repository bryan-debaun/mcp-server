// BookRepository backed by Prisma. Prisma's types and error codes stay in this
// file: callers see domain types and domain errors only (ADR 0011).

import { registerPrismaModel } from '../../db/index'
import type { Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import type { ItemStatus } from '../../domain/item-status'
import type { Rating } from '../../domain/rating'
import {
    type PrismaClientSource,
    prismaRunner,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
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

const MESSAGES = {
    entity: 'Book',
    conflict: 'ISBN already exists',
    missingReference: 'Invalid authorIds: an author does not exist',
}

const AUTHORS = { authors: { include: { author: true } } } as const

function toBook(row: any): Book {
    return {
        id: row.id,
        title: row.title,
        description: row.description ?? null,
        isbn: row.isbn ?? null,
        publishedAt: row.publishedAt ?? null,
        status: row.status as ItemStatus,
        rating: (row.rating ?? null) as Rating | null,
        review: row.review ?? null,
        ratedAt: row.ratedAt ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        authors: (row.authors ?? []).map((link: any) => ({
            id: link.author.id,
            name: link.author.name,
        })),
    }
}

function where(filter: BookFilter) {
    const clause: any = {}
    if (filter.authorId !== undefined) {
        clause.authors = { some: { authorId: filter.authorId } }
    }
    if (filter.status !== undefined) clause.status = filter.status
    if (filter.minRating !== undefined) {
        clause.rating = { gte: filter.minRating }
    }
    return { ...clause, ...searchClause(filter.search) }
}

export function createPrismaBookRepository(
    client: PrismaClientSource = sharedPrismaClient,
): BookRepository {
    // Registered on first use, not at import (the no-database registration).
    const run = prismaRunner(async () => {
        registerPrismaModel(BOOK_MODEL)
        registerPrismaModel(BOOK_AUTHOR_MODEL)
        return client()
    }, MESSAGES)

    return {
        list: (filter: BookFilter, page: Page) =>
            run(async (db) => {
                const rows = await db.book.findMany({
                    where: where(filter),
                    take: page.limit,
                    skip: page.offset,
                    include: AUTHORS,
                    // `id` breaks ties so paging is stable.
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                })
                return rows.map(toBook)
            }),

        get: (id: number) =>
            run(async (db) => {
                const row = await db.book.findUnique({
                    where: { id },
                    include: AUTHORS,
                })
                if (!row) throw new NotFoundError('Book', id)
                return toBook(row)
            }, id),

        create: (draft: BookDraft) =>
            run(async (db) => {
                const { authorIds, ...fields } = draft
                const row = await db.book.create({
                    data: {
                        ...fields,
                        authors: {
                            create: authorIds.map((authorId) => ({ authorId })),
                        },
                    },
                    include: AUTHORS,
                })
                return toBook(row)
            }),

        update: (id: number, patch: BookPatch) =>
            run(async (db) => {
                const { authorIds, ...fields } = patch
                const row = await db.book.update({
                    where: { id },
                    data: {
                        ...fields,
                        // Replace the author set in the same statement, so a
                        // failure can't leave the book with no authors.
                        ...(authorIds !== undefined && {
                            authors: {
                                deleteMany: {},
                                create: authorIds.map((authorId) => ({
                                    authorId,
                                })),
                            },
                        }),
                    },
                    include: AUTHORS,
                })
                return toBook(row)
            }, id),

        delete: (id: number) =>
            run(async (db) => {
                const row = await db.book.delete({
                    where: { id },
                    include: AUTHORS,
                })
                return toBook(row)
            }, id),
    }
}
