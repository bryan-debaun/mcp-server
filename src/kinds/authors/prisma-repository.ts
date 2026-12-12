// AuthorRepository backed by Prisma. Prisma's types and error codes stay in
// the adapter: callers see domain types and domain errors only.

import {
    createPrismaCatalogRepository,
    type PrismaClientSource,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
import {
    type Author,
    type AuthorDraft,
    type AuthorFilter,
    type AuthorPatch,
    type AuthorRepository,
    byTitle,
} from './domain'

/** The Prisma model this kind owns. */
export const AUTHOR_MODEL = 'author'

function toAuthor(row: any): Author {
    return {
        id: row.id,
        name: row.name,
        bio: row.bio ?? null,
        website: row.website ?? null,
        books: (row.books ?? [])
            .map((link: any) => ({ id: link.book.id, title: link.book.title }))
            .sort(byTitle),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}

export function createPrismaAuthorRepository(
    client: PrismaClientSource = sharedPrismaClient,
): AuthorRepository {
    return createPrismaCatalogRepository<
        Author,
        AuthorDraft,
        AuthorPatch,
        AuthorFilter
    >(
        {
            model: AUTHOR_MODEL,
            entity: 'Author',
            // The table has no unique columns besides the id.
            conflict: 'Author already exists',
            toView: toAuthor,
            where: (filter) => searchClause(filter.search, ['name', 'bio']),
            include: {
                books: {
                    include: { book: { select: { id: true, title: true } } },
                },
            },
            // By name, as authors have always been listed. Postgres compares
            // names by its collation, so the order of names differing only in
            // case or accents may differ from the in-memory adapter's.
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
        },
        client,
    )
}
