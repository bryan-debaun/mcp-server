// MovieRepository backed by Prisma. Prisma's types and error codes stay in
// the adapter: callers see domain types and domain errors only (ADR 0011).
//
// See `../prisma-works` for the shape.

import { type PrismaClientSource, sharedPrismaClient } from '../prisma-support'
import {
    createPrismaWorkRepository,
    ownColumns,
    workReviewTargets,
    workWhere,
} from '../prisma-works'
import {
    MOVIE_CONFLICT_MESSAGE,
    type Movie,
    type MovieDraft,
    type MovieFilter,
    type MoviePatch,
    type MovieRepository,
} from './domain'

/** The Prisma model this kind owns. */
export const MOVIE_MODEL = 'movie'

/** Where the review adapter files a movie's reviews (#238). */
export const movieReviewTargets = () => workReviewTargets(MOVIE_MODEL, 'Movie')

export function createPrismaMovieRepository(
    client: PrismaClientSource = sharedPrismaClient,
): MovieRepository {
    return createPrismaWorkRepository<
        Movie,
        MovieDraft,
        MoviePatch,
        MovieFilter
    >(
        {
            model: MOVIE_MODEL,
            kind: 'MOVIE',
            releasedField: 'releasedAt',
            entity: 'Movie',
            conflict: MOVIE_CONFLICT_MESSAGE,
            toView: (row, work): Movie => ({
                id: row.id,
                title: work.title,
                description: work.description,
                iasn: row.iasn ?? null,
                imdbId: row.imdbId ?? null,
                tmdbId: row.tmdbId ?? null,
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
            where: (filter: MovieFilter) => ({ work: workWhere(filter) }),
            detailData: (change) =>
                ownColumns(change, ['iasn', 'imdbId', 'tmdbId']),
        },
        client,
    )
}
