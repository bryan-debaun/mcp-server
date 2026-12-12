// VideoGameRepository backed by Prisma. Prisma's types and error codes stay
// in the adapter: callers see domain types and domain errors only (ADR 0011).

import type { ItemStatus } from '../../domain/item-status'
import type { Rating } from '../../domain/rating'
import {
    createPrismaCatalogRepository,
    type PrismaClientSource,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
import {
    type Platform,
    VIDEO_GAME_CONFLICT_MESSAGE,
    type VideoGame,
    type VideoGameDraft,
    type VideoGameFilter,
    type VideoGamePatch,
    type VideoGameRepository,
} from './domain'

/** The Prisma model this kind owns. */
export const VIDEO_GAME_MODEL = 'videoGame'

function toVideoGame(row: any): VideoGame {
    return {
        id: row.id,
        title: row.title,
        description: row.description ?? null,
        platform: row.platform as Platform,
        igdbId: row.igdbId ?? null,
        releasedAt: row.releasedAt ?? null,
        status: row.status as ItemStatus,
        rating: (row.rating ?? null) as Rating | null,
        review: row.review ?? null,
        ratedAt: row.ratedAt ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}

function where(filter: VideoGameFilter) {
    return {
        ...(filter.platform !== undefined && { platform: filter.platform }),
        ...(filter.minRating !== undefined && {
            rating: { gte: filter.minRating },
        }),
        ...searchClause(filter.search),
    }
}

export function createPrismaVideoGameRepository(
    client: PrismaClientSource = sharedPrismaClient,
): VideoGameRepository {
    return createPrismaCatalogRepository<
        VideoGame,
        VideoGameDraft,
        VideoGamePatch,
        VideoGameFilter
    >(
        {
            model: VIDEO_GAME_MODEL,
            entity: 'Video game',
            conflict: VIDEO_GAME_CONFLICT_MESSAGE,
            toView: toVideoGame,
            where,
        },
        client,
    )
}
