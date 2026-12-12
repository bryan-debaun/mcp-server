// MovieRepository backed by Prisma. Prisma's types and error codes stay in
// the adapter: callers see domain types and domain errors only (ADR 0011).

import type { ItemStatus } from '../../domain/item-status'
import type { Rating } from '../../domain/rating'
import {
    createPrismaCatalogRepository,
    type PrismaClientSource,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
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

function toMovie(row: any): Movie {
    return {
        id: row.id,
        title: row.title,
        description: row.description ?? null,
        iasn: row.iasn ?? null,
        imdbId: row.imdbId ?? null,
        releasedAt: row.releasedAt ?? null,
        status: row.status as ItemStatus,
        rating: (row.rating ?? null) as Rating | null,
        review: row.review ?? null,
        ratedAt: row.ratedAt ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}

function where(filter: MovieFilter) {
    return {
        ...(filter.status !== undefined && { status: filter.status }),
        ...(filter.minRating !== undefined && {
            rating: { gte: filter.minRating },
        }),
        ...searchClause(filter.search),
    }
}

export function createPrismaMovieRepository(
    client: PrismaClientSource = sharedPrismaClient,
): MovieRepository {
    return createPrismaCatalogRepository<
        Movie,
        MovieDraft,
        MoviePatch,
        MovieFilter
    >(
        {
            model: MOVIE_MODEL,
            entity: 'Movie',
            conflict: MOVIE_CONFLICT_MESSAGE,
            toView: toMovie,
            where,
        },
        client,
    )
}
