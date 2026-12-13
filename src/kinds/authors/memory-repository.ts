// In-memory AuthorRepository, for tests. Held to the same contract as the
// Prisma adapter by `test/kinds/authors/repository-contract.ts`.
//
// Books are linked from outside (`linkBook`), as the Prisma adapter's are
// made by the book (#228); deleting an author drops its links, as the
// database's cascade does.

import type { Clock } from '../../domain/catalog-repository'
import { createMemoryCatalogRepository, matchesSearch } from '../memory-support'
import {
    type Author,
    type AuthorBook,
    type AuthorDraft,
    type AuthorFilter,
    type AuthorPatch,
    type AuthorRepository,
    byName,
    byTitle,
} from './domain'

type StoredAuthor = Omit<Author, 'books'>

export interface MemoryAuthorRepository extends AuthorRepository {
    /** Record that `book` names this author. */
    linkBook(authorId: number, book: AuthorBook): void
}

export function createMemoryAuthorRepository(
    clock: Clock = () => new Date(),
): MemoryAuthorRepository {
    const rows = createMemoryCatalogRepository<
        StoredAuthor,
        AuthorDraft,
        AuthorPatch,
        AuthorFilter
    >(
        {
            entity: 'Author',
            // Nothing is unique: two authors may share a name.
            unique: [],
            conflict: '',
            matches: (author, filter) =>
                matchesSearch(filter.search, author.name, author.bio),
            compare: byName,
        },
        clock,
    )
    const links = new Map<number, AuthorBook[]>()
    const withBooks = (author: StoredAuthor): Author => ({
        ...author,
        books: [...(links.get(author.id) ?? [])].sort(byTitle),
    })

    return {
        list: async (filter, page) =>
            (await rows.list(filter, page)).map(withBooks),
        count: (filter) => rows.count(filter),
        get: async (id) => withBooks(await rows.get(id)),
        create: async (draft) => withBooks(await rows.create(draft)),
        update: async (id, patch) => withBooks(await rows.update(id, patch)),
        async delete(id) {
            const deleted = withBooks(await rows.delete(id))
            links.delete(id)
            return deleted
        },
        linkBook(authorId, book) {
            links.set(authorId, [...(links.get(authorId) ?? []), { ...book }])
        },
    }
}
