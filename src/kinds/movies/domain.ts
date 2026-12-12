// The Movie aggregate and its rules (ADR 0011). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// As with books, status and rating still live on the movie's own row until
// the expand migration (#232) moves them to `LibraryEntry` and `Review`.

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import type { ItemStatus } from '../../domain/item-status'
import { type Rating, ratingChange } from '../../domain/rating'

/** A movie as read. */
export interface Movie {
    id: number
    title: string
    description: string | null
    iasn: string | null
    imdbId: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new movie, already validated. */
export interface MovieDraft {
    title: string
    description: string | null
    iasn: string | null
    imdbId: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
}

/** A validated change. Absent fields are left alone. */
export type MoviePatch = Partial<MovieDraft>

export interface MovieFilter {
    minRating?: number
    /** Case-insensitive match on title or description. */
    search?: string
    status?: ItemStatus
}

export type MovieRepository = CatalogRepository<
    Movie,
    MovieDraft,
    MoviePatch,
    MovieFilter
>

/** What a caller may supply when changing a movie (before validation). */
export interface MovieChanges {
    title?: string
    description?: string | null
    iasn?: string | null
    imdbId?: string | null
    releasedAt?: Date | null
    status?: ItemStatus
    rating?: number | null
    review?: string | null
}

function checkTitle(title: string | undefined): string {
    if (title === undefined || title.trim() === '') {
        throw new ValidationError('Invalid title: must not be empty')
    }
    return title
}

/** Validate a new movie. A rating stamps `ratedAt` with `now`. */
export function draftMovie(input: MovieChanges, now: Date): MovieDraft {
    const rated = ratingChange(input.rating, now)
    return {
        title: checkTitle(input.title),
        description: input.description ?? null,
        iasn: input.iasn ?? null,
        imdbId: input.imdbId ?? null,
        releasedAt: input.releasedAt ?? null,
        status: input.status ?? 'NOT_STARTED',
        rating: rated.rating ?? null,
        ratedAt: rated.ratedAt ?? null,
        review: input.review ?? null,
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchMovie(input: MovieChanges, now: Date): MoviePatch {
    const patch: MoviePatch = { ...ratingChange(input.rating, now) }
    if (input.title !== undefined) patch.title = checkTitle(input.title)
    if (input.description !== undefined) patch.description = input.description
    if (input.iasn !== undefined) patch.iasn = input.iasn
    if (input.imdbId !== undefined) patch.imdbId = input.imdbId
    if (input.releasedAt !== undefined) patch.releasedAt = input.releasedAt
    if (input.status !== undefined) patch.status = input.status
    if (input.review !== undefined) patch.review = input.review
    return patch
}

/** A second movie with the same IASN or IMDb id. Both adapters say this. */
export const MOVIE_CONFLICT_MESSAGE = 'IASN or IMDB ID already exists'
