// The Artist aggregate and its rules (#279). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// An artist is a creator with the ARTIST role. It is rated and reviewed
// through the review tools (`/api/artists/{id}/reviews`), as a series is; its
// rating fields show the newest review. Its albums are read with it but
// written by the album, which names its artists.

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import type { Rating } from '../../domain/rating'
import { spotifyId } from '../../domain/spotify'
import { webUrl } from '../../domain/web-url'

/** An album as an artist lists it. */
export interface ArtistAlbum {
    id: number
    title: string
}

/** An artist as read, with their albums in title order. */
export interface Artist {
    id: number
    name: string
    bio: string | null
    website: string | null
    imageUrl: string | null
    spotifyId: string | null
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    albums: ArtistAlbum[]
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new artist, already validated. */
export interface ArtistDraft {
    name: string
    bio: string | null
    website: string | null
    imageUrl: string | null
    spotifyId: string | null
}

/** A validated change. Absent fields are left alone. */
export type ArtistPatch = Partial<ArtistDraft>

export interface ArtistFilter {
    /** Case-insensitive match on name or bio. */
    search?: string
}

export type ArtistRepository = CatalogRepository<
    Artist,
    ArtistDraft,
    ArtistPatch,
    ArtistFilter
>

/** What a caller may supply (before validation). */
export type ArtistChanges = Partial<ArtistDraft>

/** The message for a Spotify id another artist already has. */
export const ARTIST_SPOTIFY_ID_TAKEN = 'An artist with that Spotify id exists'

function checkName(name: string | undefined): string {
    if (name === undefined || name.trim() === '') {
        throw new ValidationError('Invalid name: must not be empty')
    }
    return name
}

const link = (field: string, value: string | null) =>
    value === null ? null : webUrl(field, value)
const spotify = (value: string | null) =>
    value === null ? null : spotifyId(value, 'artist')

export function draftArtist(input: ArtistChanges): ArtistDraft {
    return {
        name: checkName(input.name),
        bio: input.bio ?? null,
        website: link('website', input.website ?? null),
        imageUrl: link('imageUrl', input.imageUrl ?? null),
        spotifyId: spotify(input.spotifyId ?? null),
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchArtist(input: ArtistChanges): ArtistPatch {
    const patch: ArtistPatch = {}
    if (input.name !== undefined) patch.name = checkName(input.name)
    if (input.bio !== undefined) patch.bio = input.bio
    if (input.website !== undefined) {
        patch.website = link('website', input.website)
    }
    if (input.imageUrl !== undefined) {
        patch.imageUrl = link('imageUrl', input.imageUrl)
    }
    if (input.spotifyId !== undefined) {
        patch.spotifyId = spotify(input.spotifyId)
    }
    return patch
}

/** Albums in title order, `id` breaking ties: how every adapter lists them. */
export function byTitle(a: ArtistAlbum, b: ArtistAlbum): number {
    return a.title < b.title ? -1 : a.title > b.title ? 1 : a.id - b.id
}

/** Artists in name order, `id` breaking ties. */
export function byName(
    a: Pick<Artist, 'id' | 'name'>,
    b: Pick<Artist, 'id' | 'name'>,
): number {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id
}
