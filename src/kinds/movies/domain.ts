// The Movie aggregate and its rules (ADR 0011). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// As with books, status and rating are part of the aggregate as the API shows
// them, and live in `LibraryEntry` and `Review` in the database (#232).

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import type { ItemStatus } from '../../domain/item-status'
import { type Rating, ratingChange } from '../../domain/rating'
import { toReleaseDate } from '../../domain/release-date'
import {
    draftPlacement,
    patchPlacement,
    type SeriesFilter,
    type SeriesPlacement,
    type SeriesPlacementChanges,
} from '../../domain/series'

/** A movie as read. */
export interface Movie extends SeriesPlacement {
    id: number
    title: string
    description: string | null
    iasn: string | null
    imdbId: string | null
    tmdbId: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new movie, already validated. */
export interface MovieDraft extends SeriesPlacement {
    title: string
    description: string | null
    iasn: string | null
    imdbId: string | null
    tmdbId: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
}

/** A validated change. Absent fields are left alone. */
export type MoviePatch = Partial<MovieDraft>

export interface MovieFilter extends SeriesFilter {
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
export interface MovieChanges extends SeriesPlacementChanges {
    title?: string
    description?: string | null
    iasn?: string | null
    imdbId?: string | null
    tmdbId?: string | null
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
        tmdbId: tmdbIdOf(input.tmdbId),
        releasedAt: toReleaseDate(input.releasedAt),
        status: input.status ?? 'NOT_STARTED',
        rating: rated.rating ?? null,
        ratedAt: rated.ratedAt ?? null,
        review: input.review ?? null,
        ...draftPlacement(input),
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchMovie(input: MovieChanges, now: Date): MoviePatch {
    const patch: MoviePatch = {
        ...ratingChange(input.rating, now),
        ...patchPlacement(input),
    }
    if (input.title !== undefined) patch.title = checkTitle(input.title)
    if (input.description !== undefined) patch.description = input.description
    if (input.iasn !== undefined) patch.iasn = input.iasn
    if (input.imdbId !== undefined) patch.imdbId = input.imdbId
    if (input.tmdbId !== undefined) patch.tmdbId = tmdbIdOf(input.tmdbId)
    if (input.releasedAt !== undefined) {
        patch.releasedAt = toReleaseDate(input.releasedAt)
    }
    if (input.status !== undefined) patch.status = input.status
    if (input.review !== undefined) patch.review = input.review
    return patch
}

/** A TMDB id is digits; null or empty clears it. */
function tmdbIdOf(value: string | null | undefined): string | null {
    const id = value?.trim()
    if (!id) return null
    if (!/^\d+$/.test(id)) {
        throw new ValidationError(`Invalid tmdbId: ${value} (digits only)`)
    }
    return id
}

/** A second movie with the same IASN, IMDb id or TMDB id. Both adapters say this. */
export const MOVIE_CONFLICT_MESSAGE = 'IASN, IMDB ID or TMDB ID already exists'
