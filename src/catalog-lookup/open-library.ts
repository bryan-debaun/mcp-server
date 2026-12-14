// Books from Open Library (#285): no key, but it asks for restraint and a
// User-Agent that says who's calling.
//   search: https://openlibrary.org/dev/docs/api/search
//   books:  https://openlibrary.org/dev/docs/api/books

import { NotFoundError } from '../domain/errors'
import {
    type BookDraft,
    type CatalogSource,
    isbnOf,
    isoDate,
    normalizeIsbn,
    SUGGESTION_LIMIT,
    type Suggestion,
} from './domain'
import type { Upstream } from './upstream'

const BASE = 'https://openlibrary.org'
const COVERS = 'https://covers.openlibrary.org/b'

export interface OpenLibrarySearch {
    docs: {
        key: string
        title: string
        author_name?: string[]
        first_publish_year?: number
        isbn?: string[]
        cover_i?: number
    }[]
}

/** `/api/books?jscmd=data`, keyed `ISBN:…`; `{}` when there's no such book. */
export type OpenLibraryBooks = Record<
    string,
    {
        key: string
        title: string
        subtitle?: string
        authors?: { name: string }[]
        publish_date?: string
        cover?: { small?: string; medium?: string; large?: string }
    }
>

/** The edition's work, as a search by ISBN finds it. */
export interface OpenLibraryWorkSearch {
    docs: { key: string; first_publish_year?: number }[]
}

export interface OpenLibraryWork {
    description?: string | { value: string }
}

/** What the draft takes from the edition's work, when it could be read. */
export interface WorkDetails {
    description: string | null
    firstPublishYear: number | null
}

/**
 * The edition to offer for a search result. A work lists every edition's
 * ISBN in no useful order, so prefer an English-language one: 978-0 and
 * 978-1 are the English registration groups.
 */
export function pickIsbn(isbns: string[] = []): string | null {
    const valid = isbns
        .map(normalizeIsbn)
        .filter((i): i is string => i !== null)
    return (
        valid.find((i) => i.startsWith('9780') || i.startsWith('9781')) ??
        valid[0] ??
        null
    )
}

export function toBookSuggestions(body: OpenLibrarySearch): Suggestion[] {
    const out: Suggestion[] = []
    for (const doc of body.docs) {
        const isbn = pickIsbn(doc.isbn)
        // Nothing to look up without an ISBN.
        if (!isbn) continue
        out.push({
            lookupId: isbn,
            title: doc.title,
            year: doc.first_publish_year ?? null,
            credit: doc.author_name?.join(', ') ?? null,
            imageUrl: doc.cover_i ? `${COVERS}/id/${doc.cover_i}-S.jpg` : null,
            source: {
                name: 'Open Library',
                id: doc.key.replace('/works/', ''),
                url: `${BASE}${doc.key}`,
            },
        })
        if (out.length === SUGGESTION_LIMIT) break
    }
    return out
}

/** A description is a string, or `{ type, value }`. */
export function descriptionOf(work: OpenLibraryWork): string | null {
    const d = work.description
    if (!d) return null
    return (typeof d === 'string' ? d : d.value).trim() || null
}

/**
 * The book draft for `isbn`, from the edition's data and, when it could be
 * read, its work's: the description, and the year of first publication in
 * preference to this edition's date (Dune is 1965, whatever the printing).
 */
export function toBookDraft(
    isbn: string,
    books: OpenLibraryBooks,
    work: WorkDetails | null,
): BookDraft {
    const book = books[`ISBN:${isbn}`]
    if (!book) throw new NotFoundError('Book', isbn)
    const title = book.subtitle ? `${book.title}: ${book.subtitle}` : book.title
    return {
        title,
        description: work?.description ?? null,
        isbn,
        publishedAt: work?.firstPublishYear
            ? `${work.firstPublishYear}-01-01`
            : isoDate(book.publish_date),
        authors: (book.authors ?? []).map((a) => a.name),
        coverUrl: book.cover?.large ?? book.cover?.medium ?? null,
        source: {
            name: 'Open Library',
            id: book.key.replace('/books/', ''),
            url: `${BASE}${book.key}`,
        },
    }
}

export function createOpenLibrarySource(
    upstream: Upstream,
): CatalogSource<BookDraft> {
    /** The work `isbn` is an edition of, or null: the draft can do without. */
    async function workOf(isbn: string): Promise<WorkDetails | null> {
        try {
            const params = new URLSearchParams({
                q: `isbn:${isbn}`,
                fields: 'key,first_publish_year',
                limit: '1',
            })
            const [doc] = (
                await upstream.json<OpenLibraryWorkSearch>(
                    `${BASE}/search.json?${params}`,
                )
            ).docs
            if (!doc) return null
            const work = await upstream.json<OpenLibraryWork>(
                `${BASE}${doc.key}.json`,
            )
            return {
                description: descriptionOf(work),
                firstPublishYear: doc.first_publish_year ?? null,
            }
        } catch {
            return null
        }
    }

    return {
        async suggest(query) {
            const params = new URLSearchParams({
                q: query,
                fields: 'key,title,author_name,first_publish_year,isbn,cover_i',
                limit: String(SUGGESTION_LIMIT * 2),
            })
            return toBookSuggestions(
                await upstream.json<OpenLibrarySearch>(
                    `${BASE}/search.json?${params}`,
                ),
            )
        },
        async lookup(id) {
            const isbn = isbnOf(id)
            const params = new URLSearchParams({
                bibkeys: `ISBN:${isbn}`,
                format: 'json',
                jscmd: 'data',
            })
            const books = await upstream.json<OpenLibraryBooks>(
                `${BASE}/api/books?${params}`,
                undefined,
                { entity: 'Book', id: isbn },
            )
            const book = books[`ISBN:${isbn}`]
            if (!book) throw new NotFoundError('Book', isbn)
            return toBookDraft(isbn, books, await workOf(isbn))
        },
    }
}
