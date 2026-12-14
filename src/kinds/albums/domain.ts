// The Album aggregate and its rules (#279). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// An album is a work like a book: its status and rating live in
// `LibraryEntry` and the latest `Review`, its artists are creators credited
// on it. Albums don't join series; they group by artist (`artistId`).
//
// An album may name its MusicBrainz release group and its barcode (#284).
// Its track list comes from MusicBrainz and is stored with it, so reading
// an album never calls MusicBrainz (see `./details.ts`).

import { barcodeOf } from '../../domain/barcode'
import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import type { ItemStatus } from '../../domain/item-status'
import { musicBrainzId } from '../../domain/musicbrainz-id'
import { type Rating, ratingChange } from '../../domain/rating'
import { toReleaseDate } from '../../domain/release-date'
import { spotifyId } from '../../domain/spotify'
import { webUrl } from '../../domain/web-url'

/** What kind of release an album is. */
export const ALBUM_TYPES = [
    'ALBUM',
    'EP',
    'SINGLE',
    'COMPILATION',
    'LIVE',
] as const
export type AlbumType = (typeof ALBUM_TYPES)[number]

/** An artist credited on an album, by id and display name only. */
export interface ArtistSummary {
    id: number
    name: string
}

/** One song on an album, as its release lists it. */
export interface AlbumTrack {
    /** Which disc (medium), from 1. */
    disc: number
    /** Its place on that disc, from 1. */
    position: number
    /** As printed: "3", or "A3" on vinyl. */
    number: string
    title: string
    lengthMs: number | null
    isrc: string | null
}

/** An album as read: the row plus its artists and tracks. */
export interface Album {
    id: number
    title: string
    description: string | null
    albumType: AlbumType
    spotifyId: string | null
    /** The release's barcode: a UPC-A or EAN-13. */
    upc: string | null
    /** The MusicBrainz release group. */
    musicbrainzId: string | null
    coverUrl: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
    artists: ArtistSummary[]
    /** In disc then position order; empty until fetched. */
    tracks: AlbumTrack[]
}

/** Everything needed to store a new album, already validated. */
export interface AlbumDraft {
    title: string
    description: string | null
    albumType: AlbumType
    spotifyId: string | null
    upc: string | null
    musicbrainzId: string | null
    coverUrl: string | null
    releasedAt: Date | null
    status: ItemStatus
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
    artistIds: number[]
    /** Replaces the set. Written from MusicBrainz, never from callers. */
    tracks: AlbumTrack[]
}

/** A validated change. Absent fields are left alone; `artistIds` and `tracks` replace their sets. */
export type AlbumPatch = Partial<AlbumDraft>

export interface AlbumFilter {
    artistId?: number
    albumType?: AlbumType
    minRating?: number
    /** Case-insensitive match on title or description. */
    search?: string
    status?: ItemStatus
}

export type AlbumRepository = CatalogRepository<
    Album,
    AlbumDraft,
    AlbumPatch,
    AlbumFilter
>

/** What a caller may supply when creating an album (before validation). */
export interface NewAlbum {
    title: string
    description?: string | null
    albumType?: string
    spotifyId?: string | null
    upc?: string | null
    musicbrainzId?: string | null
    coverUrl?: string | null
    releasedAt?: Date | null
    status?: ItemStatus
    rating?: number | null
    review?: string | null
    artistIds?: number[]
}

/** What a caller may supply when changing an album (before validation). */
export type AlbumChanges = Partial<NewAlbum>

/** The message for an id another album already has. */
export const ALBUM_ID_TAKEN =
    'An album with that Spotify id, UPC or MusicBrainz id exists'

function checkTitle(title: string): string {
    if (title.trim() === '') {
        throw new ValidationError('Invalid title: must not be empty')
    }
    return title
}

/** A known album type, or a `ValidationError`. */
export function albumType(value: string): AlbumType {
    if (!(ALBUM_TYPES as readonly string[]).includes(value)) {
        throw new ValidationError(
            `Invalid albumType "${value}": expected one of ${ALBUM_TYPES.join(', ')}`,
        )
    }
    return value as AlbumType
}

const spotify = (value: string | null) =>
    value === null ? null : spotifyId(value, 'album')
const cover = (value: string | null) =>
    value === null ? null : webUrl('coverUrl', value)
const upc = (value: string | null) => (value === null ? null : barcodeOf(value))
const releaseGroup = (value: string | null) =>
    value === null ? null : musicBrainzId('musicbrainzId', value)

/** Validate a new album. A rating stamps `ratedAt` with `now`. */
export function draftAlbum(input: NewAlbum, now: Date): AlbumDraft {
    const rated = ratingChange(input.rating, now)
    return {
        title: checkTitle(input.title),
        description: input.description ?? null,
        albumType:
            input.albumType === undefined
                ? 'ALBUM'
                : albumType(input.albumType),
        spotifyId: spotify(input.spotifyId ?? null),
        upc: upc(input.upc ?? null),
        musicbrainzId: releaseGroup(input.musicbrainzId ?? null),
        coverUrl: cover(input.coverUrl ?? null),
        releasedAt: toReleaseDate(input.releasedAt),
        status: input.status ?? 'NOT_STARTED',
        rating: rated.rating ?? null,
        ratedAt: rated.ratedAt ?? null,
        review: input.review ?? null,
        artistIds: input.artistIds ?? [],
        tracks: [],
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchAlbum(input: AlbumChanges, now: Date): AlbumPatch {
    const patch: AlbumPatch = { ...ratingChange(input.rating, now) }
    if (input.title !== undefined) patch.title = checkTitle(input.title)
    if (input.description !== undefined) patch.description = input.description
    if (input.albumType !== undefined) {
        patch.albumType = albumType(input.albumType)
    }
    if (input.spotifyId !== undefined) {
        patch.spotifyId = spotify(input.spotifyId)
    }
    if (input.upc !== undefined) patch.upc = upc(input.upc)
    if (input.musicbrainzId !== undefined) {
        patch.musicbrainzId = releaseGroup(input.musicbrainzId)
    }
    if (input.coverUrl !== undefined) patch.coverUrl = cover(input.coverUrl)
    if (input.releasedAt !== undefined) {
        patch.releasedAt = toReleaseDate(input.releasedAt)
    }
    if (input.status !== undefined) patch.status = input.status
    if (input.review !== undefined) patch.review = input.review
    if (input.artistIds !== undefined) patch.artistIds = input.artistIds
    return patch
}
