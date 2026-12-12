// The Author aggregate and its rules (ADR 0011). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// An author's books are read with the author but never written through it:
// a book names its authors, so the link is the book's to make (#228).

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'

/** A book as an author lists it. */
export interface AuthorBook {
    id: number
    title: string
}

/** An author as read, with their books in title order. */
export interface Author {
    id: number
    name: string
    bio: string | null
    website: string | null
    books: AuthorBook[]
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new author, already validated. */
export interface AuthorDraft {
    name: string
    bio: string | null
    website: string | null
}

/** A validated change. Absent fields are left alone. */
export type AuthorPatch = Partial<AuthorDraft>

export interface AuthorFilter {
    /** Case-insensitive match on name or bio. */
    search?: string
}

export type AuthorRepository = CatalogRepository<
    Author,
    AuthorDraft,
    AuthorPatch,
    AuthorFilter
>

/** What a caller may supply (before validation). */
export type AuthorChanges = Partial<AuthorDraft>

function checkName(name: string | undefined): string {
    if (name === undefined || name.trim() === '') {
        throw new ValidationError('Invalid name: must not be empty')
    }
    return name
}

export function draftAuthor(input: AuthorChanges): AuthorDraft {
    return {
        name: checkName(input.name),
        bio: input.bio ?? null,
        website: input.website ?? null,
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchAuthor(input: AuthorChanges): AuthorPatch {
    const patch: AuthorPatch = {}
    if (input.name !== undefined) patch.name = checkName(input.name)
    if (input.bio !== undefined) patch.bio = input.bio
    if (input.website !== undefined) patch.website = input.website
    return patch
}

/** Books in title order, `id` breaking ties: how every adapter lists them. */
export function byTitle(a: AuthorBook, b: AuthorBook): number {
    return a.title < b.title ? -1 : a.title > b.title ? 1 : a.id - b.id
}

/** Authors in name order, `id` breaking ties, as they have always been listed. */
export function byName(
    a: Pick<Author, 'id' | 'name'>,
    b: Pick<Author, 'id' | 'name'>,
): number {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id
}
