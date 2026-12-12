// BookRepository backed by Prisma. Prisma's types and error codes stay in this
// file: callers see domain types and domain errors only (ADR 0011).

import { databaseUnavailableReason, initPrisma, prisma } from '../../db/index'
import type { Page } from '../../domain/catalog-repository'
import {
    ConflictError,
    NotFoundError,
    UnavailableError,
    ValidationError,
} from '../../domain/errors'
import type { ItemStatus } from '../../domain/item-status'
import type { Rating } from '../../domain/rating'
import { logger } from '../../logger'
import type {
    Book,
    BookDraft,
    BookFilter,
    BookPatch,
    BookRepository,
} from './domain'

/** Resolves the Prisma client, or throws `UnavailableError` if there is none. */
export type PrismaClientSource = () => Promise<any>

/**
 * The shared client from `src/db`, once initialised. When `DATABASE_URL` is
 * unset or the client failed to load, `src/db` installs stubs whose reads
 * return empty results; this refuses to use them.
 */
export const sharedPrismaClient: PrismaClientSource = async () => {
    await initPrisma()
    const reason = databaseUnavailableReason()
    if (reason) throw new UnavailableError(reason)
    return prisma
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

// Connection-level failures: the server, not the request, is the problem.
// https://www.prisma.io/docs/orm/reference/error-reference
const CONNECTION_CODES = new Set([
    'P1000',
    'P1001',
    'P1002',
    'P1008',
    'P1011',
    'P1017',
])

/** Translate a Prisma failure into a domain error. Unknown errors pass through. */
function translate(err: any, id?: number): unknown {
    if (err instanceof UnavailableError) return err
    const code: string | undefined = err?.code
    if (code === 'P2025' && id !== undefined)
        return new NotFoundError('Book', id)
    if (code === 'P2002') return new ConflictError('ISBN already exists')
    if (code === 'P2003') {
        return new ValidationError(
            'Invalid authorIds: an author does not exist',
        )
    }
    if (
        (code && CONNECTION_CODES.has(code)) ||
        err?.name === 'PrismaClientInitializationError'
    ) {
        // Log the detail; the error a caller sees doesn't carry hostnames.
        logger.error('book repository: database connection failed', err)
        return new UnavailableError('connection failed')
    }
    return err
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
    if (filter.search) {
        clause.OR = [
            { title: { contains: filter.search, mode: 'insensitive' } },
            { description: { contains: filter.search, mode: 'insensitive' } },
        ]
    }
    return clause
}

export function createPrismaBookRepository(
    client: PrismaClientSource = sharedPrismaClient,
): BookRepository {
    async function run<T>(
        fn: (db: any) => Promise<T>,
        id?: number,
    ): Promise<T> {
        try {
            return await fn(await client())
        } catch (err) {
            throw translate(err, id)
        }
    }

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
