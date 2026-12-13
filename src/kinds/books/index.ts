// The Book kind, as the registry receives it (ADR 0011, #230). It replaces
// the hand-wired book use cases, tools and routes of #228.
//
// A book names its authors (`authorIds`), so the link is written here and
// read from both sides; see `src/kinds/authors/`.

import {
    type ItemStatus,
    itemStatusLabel,
    parseItemStatus,
} from '../../domain/item-status'
import { parseDate } from '../input'
import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    placementChanges,
    placementFilter,
    placementResource,
} from '../series-placement'
import { tsoaControllerDocs } from '../tsoa-contract'
import {
    BookFilterInput,
    BookSchema,
    BookWithAuthorsSchema,
    CreateBookInput,
    CreateBookRequestSchema,
    ListBooksQuerySchema,
    ListBooksResponseSchema,
    UpdateBookInput,
    UpdateBookRequestSchema,
} from './definition'
import {
    type Book,
    type BookChanges,
    draftBook,
    type NewBook,
    patchBook,
} from './domain'
import { createMemoryBookRepository } from './memory-repository'
import {
    BOOK_AUTHOR_MODEL,
    BOOK_MODEL,
    bookReviewTargets,
    createPrismaBookRepository,
} from './prisma-repository'

/**
 * A book as the API publishes it: dates as ISO strings, absent optional fields
 * omitted (the spec declares them optional, not nullable), the rating fields
 * nullable, plus `statusLabel`. Every surface sends the authors.
 */
interface BookResource {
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

function toBookResource(book: Book): BookResource {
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
        ...placementResource(book),
        createdAt: book.createdAt.toISOString(),
        updatedAt: book.updatedAt.toISOString(),
        authors: book.authors.map((a) => ({ id: a.id, name: a.name })),
    }
}

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): BookChanges {
    const changes: BookChanges = placementChanges(input)
    for (const field of ['title', 'description', 'isbn', 'review'] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
    }
    const publishedAt = parseDate(
        'publishedAt',
        input.publishedAt as string | null | undefined,
    )
    if (publishedAt !== undefined) changes.publishedAt = publishedAt
    // An unrecognised status is ignored, as it always has been.
    const status = parseItemStatus(input.status as string | undefined)
    if (status !== undefined) changes.status = status
    if (input.rating !== undefined) {
        changes.rating = input.rating as number | null
    }
    if (input.authorIds !== undefined) {
        changes.authorIds = input.authorIds as number[]
    }
    return changes
}

export const books = defineResourceKind({
    name: 'book',
    plural: 'books',
    label: 'Book',
    labelPlural: 'Books',
    schemas: {
        resource: BookSchema,
        detail: BookWithAuthorsSchema,
        create: CreateBookInput,
        update: UpdateBookInput,
        filter: BookFilterInput,
    },
    http: {
        createBody: CreateBookRequestSchema,
        updateBody: UpdateBookRequestSchema,
        listQuery: ListBooksQuerySchema,
        listResponse: ListBooksResponseSchema,
        idDescription: 'Book ID',
        // What `BooksController` documented, kept by #218.
        docs: tsoaControllerDocs({
            singular: 'book',
            plural: 'books',
            article: 'a',
        }),
    },
    toolDescriptions: {
        create: 'Create a new book with optional author associations (admin only)',
        update: "Update an existing book's details and/or author associations (admin only)",
        delete: 'Delete a book (cascades to ratings and author associations) (admin only)',
        get: 'Get a book by ID with authors and ratings summary (public)',
        list: 'List books with optional filters (author, rating, search) (public)',
    },
    draft: (input, now) => {
        const changes = changesFrom(input)
        return draftBook(
            { ...changes, title: changes.title ?? '' } as NewBook,
            now,
        )
    },
    patch: (input, now) => patchBook(changesFrom(input), now),
    filter: (input) => ({
        authorId: input.authorId as number | undefined,
        minRating: input.minRating as number | undefined,
        search: (input.search as string | undefined) || undefined,
        status: parseItemStatus(input.status as string | undefined),
        ...placementFilter(input),
    }),
    // Writes have always sent the authors too, beyond the published `Book`.
    toResource: toBookResource,
    toDetail: toBookResource,
    repositories: {
        production: () => createPrismaBookRepository(),
        memory: (clock) => createMemoryBookRepository(clock),
        reviewTargets: bookReviewTargets,
    },
    prismaModels: [BOOK_MODEL, BOOK_AUTHOR_MODEL],
})
