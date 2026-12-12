// ContentCreatorRepository backed by Prisma. Prisma's types and error codes
// stay in the adapter: callers see domain types and domain errors only.

import {
    createPrismaCatalogRepository,
    type PrismaClientSource,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
import type {
    ContentCreator,
    ContentCreatorDraft,
    ContentCreatorFilter,
    ContentCreatorPatch,
    ContentCreatorRepository,
} from './domain'

/** The Prisma model this kind owns. */
export const CONTENT_CREATOR_MODEL = 'contentCreator'

function toContentCreator(row: any): ContentCreator {
    return {
        id: row.id,
        name: row.name,
        description: row.description ?? null,
        website: row.website ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}

export function createPrismaContentCreatorRepository(
    client: PrismaClientSource = sharedPrismaClient,
): ContentCreatorRepository {
    return createPrismaCatalogRepository<
        ContentCreator,
        ContentCreatorDraft,
        ContentCreatorPatch,
        ContentCreatorFilter
    >(
        {
            model: CONTENT_CREATOR_MODEL,
            entity: 'Content creator',
            // The table has no unique columns besides the id.
            conflict: 'Content creator already exists',
            toView: toContentCreator,
            where: (filter) =>
                searchClause(filter.search, ['name', 'description']),
        },
        client,
    )
}
