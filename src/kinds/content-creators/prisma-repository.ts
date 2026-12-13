// ContentCreatorRepository backed by Prisma. Prisma's types and error codes
// stay in the adapter: callers see domain types and domain errors only.
//
// Writes go to both shapes and reads come from the new one (#232). A content
// creator is a `ContentCreator` row in the old shape and, in the new, a
// `Creator` with the CONTENT_CREATOR role. The API keeps the old id, which the
// creator holds as `legacyContentCreatorId` until #233.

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

/** The Prisma model this kind owns. */
export const CONTENT_CREATOR_MODEL = 'contentCreator'

const CONTENT_CREATOR = 'CONTENT_CREATOR'

function toContentCreator(creator: any): ContentCreator {
    return {
        id: creator.legacyContentCreatorId,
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

/**
 * Where the review adapter files a content creator's reviews: their creator,
 * found by the old id the API still uses (#238).
 */
export function contentCreatorReviewTargets(): ReviewTargets {
    return {
        async resolve(db, id) {
            const creator = await db.creator.findUnique({
                where: { legacyContentCreatorId: id },
                select: { id: true },
            })
            if (!creator) throw new NotFoundError('Content creator', id)
            return { creatorId: creator.id }
        },
        async idOf(db, target) {
            if (target.creatorId === undefined) return null
            const creator = await db.creator.findUnique({
                where: { id: target.creatorId },
                select: { legacyContentCreatorId: true },
            })
            return creator?.legacyContentCreatorId ?? null
        },
    }
}

const contentCreatorWhere = (filter: ContentCreatorFilter) => ({
    legacyContentCreatorId: { not: null },
    roles: { some: { role: CONTENT_CREATOR } },
    ...searchClause(filter.search, ['name', 'bio']),
})

export function createPrismaContentCreatorRepository(
    client: PrismaClientSource = sharedPrismaClient,
): ContentCreatorRepository {
    const run = prismaRunner(catalogClient(client, [CONTENT_CREATOR_MODEL]), {
        entity: 'Content creator',
        // The table has no unique columns besides the id.
        conflict: 'Content creator already exists',
    })

    async function read(db: any, id: number): Promise<ContentCreator> {
        const creator = await db.creator.findUnique({
            where: { legacyContentCreatorId: id },
        })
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
                    // Newest first, the old id breaking ties as it always has.
                    orderBy: [
                        { createdAt: 'desc' },
                        { legacyContentCreatorId: 'desc' },
                    ],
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
                    const old = await tx.contentCreator.create({ data: draft })
                    await tx.creator.create({
                        data: {
                            ...creatorData(draft),
                            legacyContentCreatorId: old.id,
                            createdAt: old.createdAt,
                            roles: { create: { role: CONTENT_CREATOR } },
                        },
                    })
                    return read(tx, old.id)
                }),
            ),

        update: (id: number, patch: ContentCreatorPatch) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        // The old shape first: a missing id fails here (P2025).
                        await tx.contentCreator.update({
                            where: { id },
                            data: patch,
                        })
                        await tx.creator.update({
                            where: { legacyContentCreatorId: id },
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
                        await tx.creator.delete({
                            where: { legacyContentCreatorId: id },
                        })
                        await tx.contentCreator.delete({ where: { id } })
                        return creator
                    }),
                id,
            ),
    }
}
