// In-memory BookRepository: what the tool and route tests run against, so they
// need no database. It honours the same contract as the Prisma adapter, and
// `test/kinds/books/repository-contract.ts` holds both to it.

import type { Clock, Page } from '../../domain/catalog-repository'
import {
    ConflictError,
    NotFoundError,
    ValidationError,
} from '../../domain/errors'
import {
    inSeries,
    placementAfter,
    SERIES_POSITION_TAKEN,
    type SeriesPlacement,
    seriesOrder,
} from '../../domain/series'
import type {
    AuthorSummary,
    Book,
    BookDraft,
    BookFilter,
    BookPatch,
    BookRepository,
} from './domain'

type StoredBook = Omit<Book, 'authors'> & { authorIds: number[] }

export interface MemoryBookRepository extends BookRepository {
    /** Make an author known, so books can reference it. Returns its id. */
    addAuthor(name: string): number
}

export function createMemoryBookRepository(
    clock: Clock = () => new Date(),
): MemoryBookRepository {
    const books = new Map<number, StoredBook>()
    const authors = new Map<number, AuthorSummary>()
    let nextBookId = 1
    let nextAuthorId = 1

    const view = (stored: StoredBook): Book => {
        const { authorIds, ...rest } = stored
        return {
            ...rest,
            authors: authorIds
                .map((id) => authors.get(id))
                .filter((a): a is AuthorSummary => a !== undefined)
                .map((a) => ({ ...a })),
        }
    }

    const find = (id: number): StoredBook => {
        const book = books.get(id)
        if (!book) throw new NotFoundError('Book', id)
        return book
    }

    const checkAuthors = (ids: number[]) => {
        const missing = ids.filter((id) => !authors.has(id))
        if (missing.length > 0) {
            throw new ValidationError(
                `Invalid authorIds: no author with id ${missing.join(', ')}`,
            )
        }
    }

    const checkIsbn = (isbn: string | null | undefined, selfId?: number) => {
        if (isbn === null || isbn === undefined) return
        for (const other of books.values()) {
            if (other.isbn === isbn && other.id !== selfId) {
                throw new ConflictError('ISBN already exists')
            }
        }
    }

    /** A position is unique within its series (the Prisma adapter's constraint). */
    const checkPosition = (placement: SeriesPlacement, selfId?: number) => {
        if (placement.seriesId === null || placement.seriesPosition === null) {
            return
        }
        for (const other of books.values()) {
            if (
                other.id !== selfId &&
                other.seriesId === placement.seriesId &&
                other.seriesPosition === placement.seriesPosition
            ) {
                throw new ConflictError(SERIES_POSITION_TAKEN)
            }
        }
    }

    const matches = (book: StoredBook, filter: BookFilter): boolean => {
        if (!inSeries(book, filter)) return false
        if (
            filter.authorId !== undefined &&
            !book.authorIds.includes(filter.authorId)
        )
            return false
        if (filter.status !== undefined && book.status !== filter.status)
            return false
        if (
            filter.minRating !== undefined &&
            (book.rating === null || book.rating < filter.minRating)
        )
            return false
        if (filter.search) {
            const needle = filter.search.toLowerCase()
            const hay = [book.title, book.description ?? '']
            if (!hay.some((text) => text.toLowerCase().includes(needle)))
                return false
        }
        return true
    }

    return {
        addAuthor(name) {
            const id = nextAuthorId++
            authors.set(id, { id, name })
            return id
        },

        async list(filter: BookFilter, page: Page) {
            return [...books.values()]
                .filter((b) => matches(b, filter))
                .sort(
                    filter.seriesId === undefined
                        ? (a, b) =>
                              b.createdAt.getTime() - a.createdAt.getTime() ||
                              b.id - a.id
                        : seriesOrder,
                )
                .slice(page.offset, page.offset + page.limit)
                .map(view)
        },

        async count(filter: BookFilter) {
            return [...books.values()].filter((b) => matches(b, filter)).length
        },

        async get(id) {
            return view(find(id))
        },

        async create(draft: BookDraft) {
            checkAuthors(draft.authorIds)
            checkIsbn(draft.isbn)
            checkPosition(draft)
            const now = clock()
            const id = nextBookId++
            const stored: StoredBook = {
                id,
                title: draft.title,
                description: draft.description,
                isbn: draft.isbn,
                publishedAt: draft.publishedAt,
                status: draft.status,
                rating: draft.rating,
                review: draft.review,
                ratedAt: draft.ratedAt,
                seriesId: draft.seriesId,
                seriesPosition: draft.seriesPosition,
                createdAt: now,
                updatedAt: now,
                authorIds: [...draft.authorIds],
            }
            books.set(id, stored)
            return view(stored)
        },

        async update(id, patch: BookPatch) {
            const current = find(id)
            if (patch.authorIds) checkAuthors(patch.authorIds)
            const placement = placementAfter(current, patch)
            checkIsbn(patch.isbn, id)
            if (
                patch.seriesId !== undefined ||
                patch.seriesPosition !== undefined
            ) {
                checkPosition(placement, id)
            }
            const { authorIds, ...fields } = patch
            const next: StoredBook = {
                ...current,
                ...fields,
                authorIds: authorIds ? [...authorIds] : current.authorIds,
                updatedAt: clock(),
            }
            books.set(id, next)
            return view(next)
        },

        async delete(id) {
            const current = find(id)
            books.delete(id)
            return view(current)
        },
    }
}
