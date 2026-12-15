// The VideoGame aggregate and its rules (ADR 0011). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// As with books and movies, status and rating are part of the aggregate as
// the API shows them, and live in `LibraryEntry` and `Review` in the database
// (#232).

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

/** Where I play a game. The database enum lists the same three. */
export const PLATFORMS = ['PlayStation', 'Xbox', 'PC'] as const
export type Platform = (typeof PLATFORMS)[number]

/**
 * Read a platform from loose input, ignoring case ("pc", "Playstation").
 * Throws `ValidationError` for anything else.
 */
export function toPlatform(input: string): Platform {
    const found = PLATFORMS.find((p) => p.toLowerCase() === input.toLowerCase())
    if (!found) {
        throw new ValidationError(
            `Invalid platform: must be one of ${PLATFORMS.join(', ')}`,
        )
    }
    return found
}

/**
 * A game's platforms from `platforms`, the singular `platform` (deprecated,
 * #233), or both: merged, without repeats, in `PLATFORMS` order, so the first
 * is the same every time. `undefined` when neither was given; a
 * `ValidationError` when they come to nothing (`platforms: []`).
 */
export function toPlatforms(
    platforms: readonly string[] | undefined,
    platform: string | undefined,
): Platform[] | undefined {
    if (platforms === undefined && platform === undefined) return undefined
    const given = new Set(
        [
            ...(platforms ?? []),
            ...(platform === undefined ? [] : [platform]),
        ].map(toPlatform),
    )
    if (given.size === 0) {
        throw new ValidationError('Invalid platforms: at least one is required')
    }
    return PLATFORMS.filter((p) => given.has(p))
}

/** A video game as read. */
export interface VideoGame extends SeriesPlacement {
    id: number
    title: string
    description: string | null
    /** Where it's played, in `PLATFORMS` order; never empty. */
    platforms: Platform[]
    /** The first of `platforms`. Deprecated: removed from the API in #233. */
    platform: Platform
    igdbId: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new game, already validated. */
export interface VideoGameDraft extends SeriesPlacement {
    title: string
    description: string | null
    platforms: Platform[]
    /** Always `platforms[0]`: the old shape's column still needs it (#233). */
    platform: Platform
    igdbId: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
}

/** A validated change. Absent fields are left alone. */
export type VideoGamePatch = Partial<VideoGameDraft>

export interface VideoGameFilter extends SeriesFilter {
    platform?: Platform
    minRating?: number
    /** Case-insensitive match on title or description. */
    search?: string
}

export type VideoGameRepository = CatalogRepository<
    VideoGame,
    VideoGameDraft,
    VideoGamePatch,
    VideoGameFilter
>

/** What a caller may supply when changing a game (before validation). */
export interface VideoGameChanges extends SeriesPlacementChanges {
    title?: string
    description?: string | null
    platforms?: string[]
    /** Deprecated (#233): merged into `platforms`. */
    platform?: string
    igdbId?: string | null
    releasedAt?: Date | null
    status?: ItemStatus
    rating?: number | null
    review?: string | null
}

/** A second game with the same IGDB id. Both adapters say this. */
export const VIDEO_GAME_CONFLICT_MESSAGE = 'IGDB ID already exists'

function checkTitle(title: string | undefined): string {
    if (title === undefined || title.trim() === '') {
        throw new ValidationError('Invalid title: must not be empty')
    }
    return title
}

/** Validate a new game. A platform is required; a rating stamps `ratedAt`. */
export function draftVideoGame(
    input: VideoGameChanges,
    now: Date,
): VideoGameDraft {
    const platforms = toPlatforms(input.platforms, input.platform)
    if (platforms === undefined) {
        throw new ValidationError('Invalid platform: required')
    }
    const rated = ratingChange(input.rating, now)
    return {
        title: checkTitle(input.title),
        description: input.description ?? null,
        platforms,
        platform: platforms[0],
        igdbId: input.igdbId ?? null,
        releasedAt: toReleaseDate(input.releasedAt),
        status: input.status ?? 'NOT_STARTED',
        rating: rated.rating ?? null,
        ratedAt: rated.ratedAt ?? null,
        review: input.review ?? null,
        ...draftPlacement(input),
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchVideoGame(
    input: VideoGameChanges,
    now: Date,
): VideoGamePatch {
    const patch: VideoGamePatch = {
        ...ratingChange(input.rating, now),
        ...patchPlacement(input),
    }
    if (input.title !== undefined) patch.title = checkTitle(input.title)
    if (input.description !== undefined) patch.description = input.description
    // Either replaces the whole set, as `platform` always has.
    const platforms = toPlatforms(input.platforms, input.platform)
    if (platforms !== undefined) {
        patch.platforms = platforms
        patch.platform = platforms[0]
    }
    if (input.igdbId !== undefined) patch.igdbId = input.igdbId
    if (input.releasedAt !== undefined) {
        patch.releasedAt = toReleaseDate(input.releasedAt)
    }
    if (input.status !== undefined) patch.status = input.status
    if (input.review !== undefined) patch.review = input.review
    return patch
}
