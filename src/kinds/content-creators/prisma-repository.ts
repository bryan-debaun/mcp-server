// ContentCreatorRepository backed by Prisma. Prisma's types and error codes
// stay in the adapter: callers see domain types and domain errors only.
//
// A content creator is a `Creator` with the CONTENT_CREATOR role, addressed by
// the creator's id since the contract change (#233). The old `ContentCreator`
// table, whose ids the API used until then, is no longer written; the
// creators keep those ids as `legacyContentCreatorId` until the drop.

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
import type {
    ContentCreator,
    ContentCreatorDraft,
    ContentCreatorFilter,
    ContentCreatorPatch,
    ContentCreatorRepository,
} from './domain'

const CONTENT_CREATOR = 'CONTENT_CREATOR'
const IS_CONTENT_CREATOR = { roles: { some: { role: CONTENT_CREATOR } } }

function toContentCreator(creator: any): ContentCreator {
    return {
        id: creator.id,
        name: creator.name,
        description: creator.bio ?? null,
        website: creator.website ?? null,
        createdAt: creator.createdAt,
        updatedAt: creator.updatedAt,
    }
}

/** The new shape's names: a creator's description is its `bio`. */
function creatorData(change: ContentCreatorPatch) {
    const { description, ...rest } = change
    return { ...rest, ...(description !== undefined && { bio: description }) }
}

const contentCreator = (db: any, id: number) =>
    db.creator.findFirst({ where: { id, ...IS_CONTENT_CREATOR } })

/** Where the review adapter files a content creator's reviews: their creator (#238). */
export function contentCreatorReviewTargets(): ReviewTargets {
    return {
        async resolve(db, id) {
            if (!(await contentCreator(db, id))) {
                throw new NotFoundError('Content creator', id)
            }
            return { creatorId: id }
        },
        async idOf(db, target) {
            if (target.creatorId === undefined) return null
            return (await contentCreator(db, target.creatorId))
                ? target.creatorId
                : null
        },
    }
}

const contentCreatorWhere = (filter: ContentCreatorFilter) => ({
    ...IS_CONTENT_CREATOR,
    ...searchClause(filter.search, ['name', 'bio']),
})

export function createPrismaContentCreatorRepository(
    client: PrismaClientSource = sharedPrismaClient,
): ContentCreatorRepository {
    const run = prismaRunner(catalogClient(client, []), {
        entity: 'Content creator',
        // The table has no unique columns besides the id.
        conflict: 'Content creator already exists',
    })

    async function read(db: any, id: number): Promise<ContentCreator> {
        const creator = await contentCreator(db, id)
        if (!creator) throw new NotFoundError('Content creator', id)
        return toContentCreator(creator)
    }

    return {
        list: (filter: ContentCreatorFilter, page: Page) =>
            run(async (db) => {
                const rows = await db.creator.findMany({
                    where: contentCreatorWhere(filter),
                    take: page.limit,
                    skip: page.offset,
                    // Newest first, as content creators have always been.
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                })
                return rows.map(toContentCreator)
            }),

        count: (filter: ContentCreatorFilter) =>
            run((db) =>
                db.creator.count({ where: contentCreatorWhere(filter) }),
            ),

        get: (id: number) => run((db) => read(db, id), id),

        create: (draft: ContentCreatorDraft) =>
            run((db) =>
                inTransaction(db, async (tx) => {
                    const creator = await tx.creator.create({
                        data: {
                            ...creatorData(draft),
                            roles: { create: { role: CONTENT_CREATOR } },
                        },
                        select: { id: true },
                    })
                    return read(tx, creator.id)
                }),
            ),

        update: (id: number, patch: ContentCreatorPatch) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        await read(tx, id)
                        await tx.creator.update({
                            where: { id },
                            data: creatorData(patch),
                        })
                        return read(tx, id)
                    }),
                id,
            ),

        delete: (id: number) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const creator = await read(tx, id)
                        // Cascades: roles and reviews.
                        await tx.creator.delete({ where: { id } })
                        return creator
                    }),
                id,
            ),
    }
}
