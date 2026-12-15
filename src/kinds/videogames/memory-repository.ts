// In-memory VideoGameRepository, for tests. Held to the same contract as the
// Prisma adapter by `test/kinds/videogames/repository-contract.ts`.

import type { Clock } from '../../domain/catalog-repository'
import { createMemoryCatalogRepository, matchesSearch } from '../memory-support'
import { inSeries, placementMemoryRules } from '../series-placement'
import {
    VIDEO_GAME_CONFLICT_MESSAGE,
    type VideoGame,
    type VideoGameDraft,
    type VideoGameFilter,
    type VideoGamePatch,
    type VideoGameRepository,
} from './domain'

export function createMemoryVideoGameRepository(
    clock: Clock = () => new Date(),
): VideoGameRepository {
    return createMemoryCatalogRepository<
        VideoGame,
        VideoGameDraft,
        VideoGamePatch,
        VideoGameFilter
    >(
        {
            entity: 'Video game',
            unique: ['igdbId'],
            conflict: VIDEO_GAME_CONFLICT_MESSAGE,
            matches: (game, filter) =>
                (filter.platform === undefined ||
                    game.platforms.includes(filter.platform)) &&
                (filter.minRating === undefined ||
                    (game.rating !== null &&
                        game.rating >= filter.minRating)) &&
                matchesSearch(filter.search, game.title, game.description) &&
                inSeries(game, filter),
            ...placementMemoryRules,
        },
        clock,
    )
}
