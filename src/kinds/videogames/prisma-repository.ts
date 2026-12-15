// VideoGameRepository backed by Prisma. Prisma's types and error codes stay
// in the adapter: callers see domain types and domain errors only (ADR 0011).
//
// See `../prisma-works` for the shape. A game's platforms are
// `VideoGamePlatform` rows; the old `VideoGame.platform` column is no longer
// written (#233).

import { type PrismaClientSource, sharedPrismaClient } from '../prisma-support'
import {
    createPrismaWorkRepository,
    ownColumns,
    workReviewTargets,
    workWhere,
} from '../prisma-works'
import {
    type Platform,
    VIDEO_GAME_CONFLICT_MESSAGE,
    type VideoGame,
    type VideoGameDraft,
    type VideoGameFilter,
    type VideoGamePatch,
    type VideoGameRepository,
} from './domain'

/** The Prisma models this kind owns: the game, and its platforms. */
export const VIDEO_GAME_MODEL = 'videoGame'
export const VIDEO_GAME_PLATFORM_MODEL = 'videoGamePlatform'

/** Where the review adapter files a video game's reviews (#238). */
export const videoGameReviewTargets = () =>
    workReviewTargets(VIDEO_GAME_MODEL, 'Video game')

export function createPrismaVideoGameRepository(
    client: PrismaClientSource = sharedPrismaClient,
): VideoGameRepository {
    return createPrismaWorkRepository<
        VideoGame,
        VideoGameDraft,
        VideoGamePatch,
        VideoGameFilter
    >(
        {
            model: VIDEO_GAME_MODEL,
            models: [VIDEO_GAME_PLATFORM_MODEL],
            kind: 'VIDEO_GAME',
            releasedField: 'releasedAt',
            entity: 'Video game',
            conflict: VIDEO_GAME_CONFLICT_MESSAGE,
            // In the enum's order, so "the first" is the same every read.
            include: { platforms: { orderBy: { platform: 'asc' } } },
            toView: (row, work): VideoGame => ({
                id: row.id,
                title: work.title,
                description: work.description,
                platforms: row.platforms.map(
                    (p: { platform: Platform }) => p.platform,
                ),
                platform: row.platforms[0]?.platform as Platform,
                igdbId: row.igdbId ?? null,
                releasedAt: work.released,
                status: work.status,
                rating: work.rating,
                review: work.review,
                ratedAt: work.ratedAt,
                seriesId: work.seriesId,
                seriesPosition: work.seriesPosition,
                createdAt: work.createdAt,
                updatedAt: work.updatedAt,
            }),
            where: (filter: VideoGameFilter) => ({
                ...(filter.platform !== undefined && {
                    platforms: { some: { platform: filter.platform } },
                }),
                work: workWhere(filter),
            }),
            // The game's own column and its platforms, in one statement.
            detailData: ({ platforms, ...change }, creating) => ({
                ...ownColumns(change, ['igdbId']),
                ...(platforms !== undefined && {
                    platforms: {
                        ...(!creating && { deleteMany: {} }),
                        create: platforms.map((platform: Platform) => ({
                            platform,
                        })),
                    },
                }),
            }),
        },
        client,
    )
}
