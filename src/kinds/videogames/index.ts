// The VideoGame kind, as the registry receives it (ADR 0011, #230). It
// replaces five hand-written tools and `VideoGamesController`.

import { itemStatusLabel, parseItemStatus } from '../../domain/item-status'
import { parseDate } from '../input'
import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    placementChanges,
    placementFilter,
    placementResource,
} from '../series-placement'
import {
    CreateVideoGameInput,
    CreateVideoGameRequestSchema,
    ListVideoGamesQuerySchema,
    UpdateVideoGameInput,
    UpdateVideoGameRequestSchema,
    VideoGameFilterInput,
    VideoGameSchema,
} from './definition'
import {
    draftVideoGame,
    patchVideoGame,
    toPlatform,
    type VideoGame,
    type VideoGameChanges,
    type VideoGameFilter,
} from './domain'
import { createMemoryVideoGameRepository } from './memory-repository'
import {
    createPrismaVideoGameRepository,
    VIDEO_GAME_MODEL,
    VIDEO_GAME_PLATFORM_MODEL,
    videoGameReviewTargets,
} from './prisma-repository'

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): VideoGameChanges {
    const changes: VideoGameChanges = placementChanges(input)
    for (const field of [
        'title',
        'description',
        'platform',
        'igdbId',
        'review',
    ] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
    }
    if (input.platforms !== undefined) {
        changes.platforms = input.platforms as string[]
    }
    const releasedAt = parseDate('releasedAt', input.releasedAt)
    if (releasedAt !== undefined) changes.releasedAt = releasedAt
    // An unrecognised status is ignored, as it always has been.
    const status = parseItemStatus(input.status as string | undefined)
    if (status !== undefined) changes.status = status
    if (input.rating !== undefined) {
        changes.rating = input.rating as number | null
    }
    return changes
}

/**
 * A game as the API publishes it: dates as ISO strings, absent optional
 * fields omitted (the spec declares them optional, not nullable), the rating
 * fields nullable, plus `statusLabel`.
 */
function toVideoGameResource(game: VideoGame) {
    return {
        id: game.id,
        title: game.title,
        status: game.status,
        statusLabel: itemStatusLabel(game.status),
        ...(game.description !== null && { description: game.description }),
        platforms: game.platforms,
        platform: game.platform,
        ...(game.igdbId !== null && { igdbId: game.igdbId }),
        ...(game.releasedAt !== null && {
            releasedAt: game.releasedAt.toISOString(),
        }),
        createdAt: game.createdAt.toISOString(),
        updatedAt: game.updatedAt.toISOString(),
        rating: game.rating,
        review: game.review,
        ratedAt: game.ratedAt?.toISOString() ?? null,
        ...placementResource(game),
    }
}

export const videoGames = defineResourceKind({
    name: 'videogame',
    plural: 'videogames',
    label: 'Video game',
    labelPlural: 'Video games',
    // The names these surfaces have always used.
    keys: { list: 'videoGames', deleted: 'game' },
    schemas: {
        resource: VideoGameSchema,
        create: CreateVideoGameInput,
        update: UpdateVideoGameInput,
        filter: VideoGameFilterInput,
    },
    http: {
        createBody: CreateVideoGameRequestSchema,
        updateBody: UpdateVideoGameRequestSchema,
        listQuery: ListVideoGamesQuerySchema,
    },
    draft: (input, now) => draftVideoGame(changesFrom(input), now),
    patch: (input, now) => patchVideoGame(changesFrom(input), now),
    filter: (input): VideoGameFilter => ({
        // Games on this platform, among others. An empty `?platform=` means
        // no filter, as it always has. Not deprecated: it reads as well
        // against a set as against one (#233).
        platform: input.platform
            ? toPlatform(input.platform as string)
            : undefined,
        minRating: input.minRating as number | undefined,
        search: (input.search as string | undefined) || undefined,
        ...placementFilter(input),
    }),
    toResource: toVideoGameResource,
    repositories: {
        production: () => createPrismaVideoGameRepository(),
        memory: (clock) => createMemoryVideoGameRepository(clock),
        reviewTargets: videoGameReviewTargets,
    },
    prismaModels: [VIDEO_GAME_MODEL, VIDEO_GAME_PLATFORM_MODEL],
})
