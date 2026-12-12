// The book use cases, shared by the MCP tools and the REST routes so they can't
// drift apart. Each one parses loose input, applies the domain rules, calls
// the repository and returns the published representation. Errors are domain
// errors; each adapter translates them (HTTP status, MCP error result).

import { type Clock, systemClock } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import {
    type ItemStatus,
    itemStatusLabel,
    parseItemStatus,
} from '../../domain/item-status'
import {
    type Book,
    type BookChanges,
    type BookRepository,
    draftBook,
    type NewBook,
    patchBook,
} from './domain'

/** Fields as they arrive from a tool call or request body. */
export interface BookInput {
    title?: string
    description?: string | null
    isbn?: string | null
    publishedAt?: string | null
    status?: string
    rating?: number | null
    review?: string | null
    authorIds?: number[]
}

export interface ListBooksInput {
    authorId?: number
    minRating?: number
    search?: string
    status?: string
    limit?: number
    offset?: number
}

/**
 * A book as the API publishes it: dates as ISO strings, absent optional fields
 * omitted (the spec declares them optional, not nullable), the rating fields
 * nullable, plus `statusLabel`.
 */
export interface BookResource {
    id: number
    title: string
    description?: string
    isbn?: string
    publishedAt?: string
    status: ItemStatus
    statusLabel?: string
    rating: number | null
    review: string | null
    ratedAt: string | null
    createdAt: string
    updatedAt: string
    authors: { id: number; name: string }[]
}

export function toBookResource(book: Book): BookResource {
    return {
        id: book.id,
        title: book.title,
        ...(book.description !== null && { description: book.description }),
        ...(book.isbn !== null && { isbn: book.isbn }),
        ...(book.publishedAt !== null && {
            publishedAt: book.publishedAt.toISOString(),
        }),
        status: book.status,
        statusLabel: itemStatusLabel(book.status),
        rating: book.rating,
        review: book.review,
        ratedAt: book.ratedAt?.toISOString() ?? null,
        createdAt: book.createdAt.toISOString(),
        updatedAt: book.updatedAt.toISOString(),
        authors: book.authors.map((a) => ({ id: a.id, name: a.name })),
    }
}

/** "" and null clear a date; anything else must parse. */
function parseDate(field: string, value: string | null | undefined) {
    if (value === undefined) return undefined
    if (value === null || value === '') return null
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) {
        throw new ValidationError(`Invalid ${field}: not a date`)
    }
    return date
}

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: BookInput): BookChanges {
    const changes: BookChanges = {}
    if (input.title !== undefined) changes.title = input.title
    if (input.description !== undefined) changes.description = input.description
    if (input.isbn !== undefined) changes.isbn = input.isbn
    const publishedAt = parseDate('publishedAt', input.publishedAt)
    if (publishedAt !== undefined) changes.publishedAt = publishedAt
    // An unrecognised status is ignored, as it always has been.
    const status = parseItemStatus(input.status)
    if (status !== undefined) changes.status = status
    if (input.rating !== undefined) changes.rating = input.rating
    if (input.review !== undefined) changes.review = input.review
    if (input.authorIds !== undefined) changes.authorIds = input.authorIds
    return changes
}

export interface BookOperations {
    list(input: ListBooksInput): Promise<{
        books: BookResource[]
        total: number
        limit: number
        offset: number
    }>
    get(id: number): Promise<BookResource>
    create(input: BookInput): Promise<BookResource>
    update(id: number, input: BookInput): Promise<BookResource>
    remove(id: number): Promise<BookResource>
}

export function createBookOperations(deps: {
    books: BookRepository
    clock?: Clock
}): BookOperations {
    const { books } = deps
    const clock = deps.clock ?? systemClock

    return {
        async list(input) {
            const limit = input.limit ?? 50
            const offset = input.offset ?? 0
            const found = await books.list(
                {
                    authorId: input.authorId,
                    minRating: input.minRating,
                    search: input.search || undefined,
                    status: parseItemStatus(input.status),
                },
                { limit, offset },
            )
            const resources = found.map(toBookResource)
            // `total` is the page's size, as it always has been; a true count
            // would be a contract change.
            return { books: resources, total: resources.length, limit, offset }
        },

        async get(id) {
            return toBookResource(await books.get(id))
        },

        async create(input) {
            const changes = changesFrom(input)
            const draft = draftBook(
                { ...changes, title: changes.title ?? '' } as NewBook,
                clock(),
            )
            return toBookResource(await books.create(draft))
        },

        async update(id, input) {
            const patch = patchBook(changesFrom(input), clock())
            return toBookResource(await books.update(id, patch))
        },

        async remove(id) {
            return toBookResource(await books.delete(id))
        },
    }
}
