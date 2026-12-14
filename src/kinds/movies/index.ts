// The Movie kind, as the registry receives it (ADR 0011, #229). Everything
// Movies used to hand-write (five tools, a TSOA controller, the audit entry,
// the DB-less stub) comes from this one definition.

import { itemStatusLabel, parseItemStatus } from '../../domain/item-status'
import { parseDate } from '../input'
import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    placementChanges,
    placementFilter,
    placementResource,
} from '../series-placement'
import {
    CreateMovieInput,
    CreateMovieRequestSchema,
    ListMoviesQuerySchema,
    MovieFilterInput,
    MovieSchema,
    UpdateMovieInput,
    UpdateMovieRequestSchema,
} from './definition'
import {
    draftMovie,
    type Movie,
    type MovieChanges,
    type MovieFilter,
    patchMovie,
} from './domain'
import { createMemoryMovieRepository } from './memory-repository'
import {
    createPrismaMovieRepository,
    MOVIE_MODEL,
    movieReviewTargets,
} from './prisma-repository'

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): MovieChanges {
    const changes: MovieChanges = placementChanges(input)
    for (const field of [
        'title',
        'description',
        'iasn',
        'imdbId',
        'tmdbId',
        'review',
    ] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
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
 * A movie as the API publishes it: dates as ISO strings, absent optional
 * fields omitted (the spec declares them optional, not nullable), the rating
 * fields nullable, plus `statusLabel`.
 */
function toMovieResource(movie: Movie) {
    return {
        id: movie.id,
        title: movie.title,
        status: movie.status,
        statusLabel: itemStatusLabel(movie.status),
        ...(movie.description !== null && { description: movie.description }),
        ...(movie.iasn !== null && { iasn: movie.iasn }),
        ...(movie.imdbId !== null && { imdbId: movie.imdbId }),
        ...(movie.tmdbId !== null && { tmdbId: movie.tmdbId }),
        ...(movie.releasedAt !== null && {
            releasedAt: movie.releasedAt.toISOString(),
        }),
        createdAt: movie.createdAt.toISOString(),
        updatedAt: movie.updatedAt.toISOString(),
        rating: movie.rating,
        review: movie.review,
        ratedAt: movie.ratedAt?.toISOString() ?? null,
        ...placementResource(movie),
    }
}

export const movies = defineResourceKind({
    name: 'movie',
    plural: 'movies',
    label: 'Movie',
    labelPlural: 'Movies',
    schemas: {
        resource: MovieSchema,
        create: CreateMovieInput,
        update: UpdateMovieInput,
        filter: MovieFilterInput,
    },
    http: {
        createBody: CreateMovieRequestSchema,
        updateBody: UpdateMovieRequestSchema,
        listQuery: ListMoviesQuerySchema,
    },
    draft: (input, now) => draftMovie(changesFrom(input), now),
    patch: (input, now) => patchMovie(changesFrom(input), now),
    filter: (input): MovieFilter => ({
        minRating: input.minRating as number | undefined,
        search: (input.search as string | undefined) || undefined,
        status: parseItemStatus(input.status as string | undefined),
        ...placementFilter(input),
    }),
    toResource: toMovieResource,
    repositories: {
        production: () => createPrismaMovieRepository(),
        memory: (clock) => createMemoryMovieRepository(clock),
        reviewTargets: movieReviewTargets,
    },
    prismaModels: [MOVIE_MODEL],
})
