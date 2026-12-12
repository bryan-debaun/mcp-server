// The Book aggregate and its rules (ADR 0011). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// Until the expand migration (#232) a book's status and rating still live on
// its own row, so they are part of this aggregate for now. ADR 0011 moves them
// to `LibraryEntry` and `Review`; the repository port is the seam that change
// goes through.

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import type { ItemStatus } from '../../domain/item-status'
import { type Rating, ratingChange } from '../../domain/rating'

/** A creator credited on a book, by id and display name only. */
export interface AuthorSummary {
    id: number
    name: string
}

/** A book as read: the row plus its authors. */
export interface Book {
    id: number
    title: string
    description: string | null
    isbn: string | null
    publishedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
    authors: AuthorSummary[]
}

/** Everything needed to store a new book, already validated. */
export interface BookDraft {
    title: string
    description: string | null
    isbn: string | null
    publishedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
    authorIds: number[]
}

/** A validated change. Absent fields are left alone; `authorIds` replaces the set. */
export interface BookPatch {
    title?: string
    description?: string | null
    isbn?: string | null
    publishedAt?: Date | null
    status?: ItemStatus
    rating?: Rating | null
    ratedAt?: Date | null
    review?: string | null
    authorIds?: number[]
}

export interface BookFilter {
    authorId?: number
    minRating?: number
    /** Case-insensitive match on title or description. */
    search?: string
    status?: ItemStatus
}

export type BookRepository = CatalogRepository<
    Book,
    BookDraft,
    BookPatch,
    BookFilter
>

/** What a caller may supply when creating a book (before validation). */
export interface NewBook {
    title: string
    description?: string | null
    isbn?: string | null
    publishedAt?: Date | null
    status?: ItemStatus
    rating?: number | null
    review?: string | null
    authorIds?: number[]
}

/** What a caller may supply when changing a book (before validation). */
export type BookChanges = Partial<NewBook>

function checkTitle(title: string): string {
    if (title.trim() === '') {
        throw new ValidationError('Invalid title: must not be empty')
    }
    return title
}

/** Validate a new book. A rating stamps `ratedAt` with `now`. */
export function draftBook(input: NewBook, now: Date): BookDraft {
    const rated = ratingChange(input.rating, now)
    return {
        title: checkTitle(input.title),
        description: input.description ?? null,
        isbn: input.isbn ?? null,
        publishedAt: input.publishedAt ?? null,
        status: input.status ?? 'NOT_STARTED',
        rating: rated.rating ?? null,
        ratedAt: rated.ratedAt ?? null,
        review: input.review ?? null,
        authorIds: input.authorIds ?? [],
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchBook(input: BookChanges, now: Date): BookPatch {
    const patch: BookPatch = { ...ratingChange(input.rating, now) }
    if (input.title !== undefined) patch.title = checkTitle(input.title)
    if (input.description !== undefined) patch.description = input.description
    if (input.isbn !== undefined) patch.isbn = input.isbn
    if (input.publishedAt !== undefined) patch.publishedAt = input.publishedAt
    if (input.status !== undefined) patch.status = input.status
    if (input.review !== undefined) patch.review = input.review
    if (input.authorIds !== undefined) patch.authorIds = input.authorIds
    return patch
}
