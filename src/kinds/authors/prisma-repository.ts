// AuthorRepository backed by Prisma. Prisma's types and error codes stay in
// the adapter: callers see domain types and domain errors only.
//
// Writes go to both shapes and reads come from the new one (#232). An author
// is an `Author` row in the old shape and, in the new, the `Creator` with the
// same id and the AUTHOR role. Its books are its AUTHOR contributions.

import type { Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import type { ReviewTargets } from '../../reviews/prisma-repository'
import {
    type PrismaClientSource,
    prismaRunner,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
import { catalogClient, inTransaction } from '../prisma-works'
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

const AUTHOR = 'AUTHOR'
const IS_AUTHOR = { roles: { some: { role: AUTHOR } } }

const INCLUDE = {
    contributions: {
        where: { role: AUTHOR },
        include: {
            work: { select: { title: true, book: { select: { id: true } } } },
        },
    },
}

function toAuthor(creator: any): Author {
    return {
        id: creator.id,
        name: creator.name,
        bio: creator.bio ?? null,
        website: creator.website ?? null,
        books: creator.contributions
            .filter((c: any) => c.work.book)
            .map((c: any) => ({ id: c.work.book.id, title: c.work.title }))
            .sort(byTitle),
        createdAt: creator.createdAt,
        updatedAt: creator.updatedAt,
    }
}

/** Where the review adapter files an author's reviews: their creator (#238). */
export function authorReviewTargets(): ReviewTargets {
    const author = (db: any, id: number) =>
        db.creator.findFirst({
            where: { id, ...IS_AUTHOR },
            select: { id: true },
        })
    return {
        async resolve(db, id) {
            if (!(await author(db, id))) throw new NotFoundError('Author', id)
            return { creatorId: id }
        },
        async idOf(db, target) {
            if (target.creatorId === undefined) return null
            return (await author(db, target.creatorId))
                ? target.creatorId
                : null
        },
    }
}

const authorWhere = (filter: AuthorFilter) => ({
    ...IS_AUTHOR,
    ...searchClause(filter.search, ['name', 'bio']),
})

export function createPrismaAuthorRepository(
    client: PrismaClientSource = sharedPrismaClient,
): AuthorRepository {
    const run = prismaRunner(catalogClient(client, [AUTHOR_MODEL]), {
        entity: 'Author',
        // The table has no unique columns besides the id.
        conflict: 'Author already exists',
    })

    async function read(db: any, id: number): Promise<Author> {
        const creator = await db.creator.findFirst({
            where: { id, ...IS_AUTHOR },
            include: INCLUDE,
        })
        if (!creator) throw new NotFoundError('Author', id)
        return toAuthor(creator)
    }

    return {
        list: (filter: AuthorFilter, page: Page) =>
            run(async (db) => {
                const rows = await db.creator.findMany({
                    where: authorWhere(filter),
                    take: page.limit,
                    skip: page.offset,
                    include: INCLUDE,
                    // By name, as authors have always been listed. Postgres
                    // compares names by its collation, so the order of names
                    // differing only in case or accents may differ from the
                    // in-memory adapter's.
                    orderBy: [{ name: 'asc' }, { id: 'asc' }],
                })
                return rows.map(toAuthor)
            }),

        count: (filter: AuthorFilter) =>
            run((db) => db.creator.count({ where: authorWhere(filter) })),

        get: (id: number) => run((db) => read(db, id), id),

        create: (draft: AuthorDraft) =>
            run((db) =>
                inTransaction(db, async (tx) => {
                    // The creator's sequence hands out the id; the Author row
                    // takes the same one (it was moved past every author's).
                    const creator = await tx.creator.create({
                        data: { ...draft, roles: { create: { role: AUTHOR } } },
                        select: { id: true, createdAt: true },
                    })
                    await tx.author.create({
                        data: {
                            ...draft,
                            id: creator.id,
                            createdAt: creator.createdAt,
                        },
                    })
                    return read(tx, creator.id)
                }),
            ),

        update: (id: number, patch: AuthorPatch) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        await read(tx, id)
                        await tx.author.update({ where: { id }, data: patch })
                        await tx.creator.update({ where: { id }, data: patch })
                        return read(tx, id)
                    }),
                id,
            ),

        delete: (id: number) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const author = await read(tx, id)
                        // Cascades: BookAuthor from Author; contributions,
                        // roles and reviews from Creator.
                        await tx.author.delete({ where: { id } })
                        await tx.creator.delete({ where: { id } })
                        return author
                    }),
                id,
            ),
    }
}
