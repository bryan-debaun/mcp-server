// In-memory MovieRepository, for tests. Held to the same contract as the
// Prisma adapter by `test/kinds/movies/repository-contract.ts`.

import type { Clock } from '../../domain/catalog-repository'
import { createMemoryCatalogRepository, matchesSearch } from '../memory-support'
import { inSeries, placementMemoryRules } from '../series-placement'
import {
    MOVIE_CONFLICT_MESSAGE,
    type Movie,
    type MovieDraft,
    type MovieFilter,
    type MoviePatch,
    type MovieRepository,
} from './domain'

export function createMemoryMovieRepository(
    clock: Clock = () => new Date(),
): MovieRepository {
    return createMemoryCatalogRepository<
        Movie,
        MovieDraft,
        MoviePatch,
        MovieFilter
    >(
        {
            entity: 'Movie',
            unique: ['iasn', 'imdbId', 'tmdbId'],
            conflict: MOVIE_CONFLICT_MESSAGE,
            matches: (movie, filter) =>
                (filter.status === undefined ||
                    movie.status === filter.status) &&
                (filter.minRating === undefined ||
                    (movie.rating !== null &&
                        movie.rating >= filter.minRating)) &&
                matchesSearch(filter.search, movie.title, movie.description) &&
                inSeries(movie, filter),
            ...placementMemoryRules,
        },
        clock,
    )
}
