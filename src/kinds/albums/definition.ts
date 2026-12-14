// The Album kind's Zod shapes (#279): the tool inputs and the published
// resource. New in the contract, so the REST bodies and query are the
// factory's defaults: the tool inputs made strict, the filter plus paging.

import { z } from 'zod'
import '../../openapi/extend'
import {
    CreateRatingInputFields,
    UpdateRatingInputFields,
} from '../../tools/db/rating'
import { ItemStatusSchema } from '../books/definition'
import { ALBUM_TYPES } from './domain'

/** What kind of release an album is; published as the `AlbumType` component. */
export const AlbumTypeSchema = z.enum(ALBUM_TYPES).openapi('AlbumType')

// Next to a `$ref`, a description makes Zod wrap the schema in `allOf`, so
// the enums go undescribed; their component names say what they are.
const optionalStatus = ItemStatusSchema.optional()
const optionalAlbumType = AlbumTypeSchema.optional()

const SPOTIFY_ID =
    'Spotify album id, `spotify:album:` URI or open.spotify.com link; stored as the id. Unique'
const UPC =
    "The release's barcode: a UPC-A (12 digits) or EAN-13 (13 digits). Unique"
const MUSICBRAINZ_ID =
    'MusicBrainz release group id (a UUID). Unique. Setting it fetches the track list, and a cover if the album has none'
const COVER_URL = 'Cover image URL (http or https)'
const RELEASED_AT = 'Release date (ISO 8601)'
const ARTIST_IDS =
    'The artists credited on the album, by id. Replaces the set on update'

export const CreateAlbumInput = {
    title: z.string().describe('Album title'),
    albumType: optionalAlbumType,
    status: optionalStatus,
    description: z.string().optional().describe('Album description'),
    spotifyId: z.string().optional().describe(SPOTIFY_ID),
    upc: z.string().optional().describe(UPC),
    musicbrainzId: z.string().optional().describe(MUSICBRAINZ_ID),
    coverUrl: z.string().optional().describe(COVER_URL),
    releasedAt: z.string().optional().describe(RELEASED_AT),
    ...CreateRatingInputFields,
    artistIds: z.array(z.number()).optional().describe(ARTIST_IDS),
}

/** Without `id`: the factory adds it. */
export const UpdateAlbumInput = {
    title: z.string().optional().describe('Album title'),
    albumType: optionalAlbumType,
    status: optionalStatus,
    description: z
        .string()
        .nullable()
        .optional()
        .describe('Album description. Null clears it'),
    spotifyId: z
        .string()
        .nullable()
        .optional()
        .describe(`${SPOTIFY_ID}. Null clears it`),
    upc: z.string().nullable().optional().describe(`${UPC}. Null clears it`),
    musicbrainzId: z
        .string()
        .nullable()
        .optional()
        .describe(`${MUSICBRAINZ_ID}. Null clears it and the track list`),
    coverUrl: z
        .string()
        .nullable()
        .optional()
        .describe(`${COVER_URL}. Null clears it`),
    releasedAt: z
        .string()
        .nullable()
        .optional()
        .describe(`${RELEASED_AT}. Null clears it`),
    ...UpdateRatingInputFields,
    artistIds: z.array(z.number()).optional().describe(ARTIST_IDS),
}

/** Without `limit`/`offset`: the factory adds them. */
export const AlbumFilterInput = {
    artistId: z
        .number()
        .optional()
        .describe('Only albums crediting this artist'),
    albumType: optionalAlbumType,
    minRating: z.number().optional().describe('Minimum rating (1-10)'),
    search: z.string().optional().describe('Search in title and description'),
    status: optionalStatus,
}

const albumFields = {
    id: z.number(),
    title: z.string(),
    description: z.string().optional(),
    albumType: AlbumTypeSchema,
    spotifyId: z.string().optional(),
    upc: z.string().optional().describe("The release's barcode"),
    musicbrainzId: z
        .string()
        .optional()
        .describe('The MusicBrainz release group'),
    coverUrl: z.string().optional(),
    releasedAt: z.string().optional(),
    status: ItemStatusSchema,
    rating: z
        .number()
        .nullable()
        .describe('The newest rating given in its reviews'),
    review: z
        .string()
        .nullable()
        .describe('The newest text written in its reviews'),
    ratedAt: z.string().nullable().describe('When that rating was given'),
    artists: z.array(z.object({ id: z.number(), name: z.string() })),
    createdAt: z.string(),
    updatedAt: z.string(),
}

/** An album as the API publishes it, with its artists: what create, update and list return. */
export const AlbumSchema = z.object(albumFields).openapi('Album', {
    description:
        'A music release: an album, EP, single, compilation or live record, with its artists',
    additionalProperties: false,
})

/** One song on an album, as its release lists it. */
export const AlbumTrackSchema = z
    .object({
        disc: z.number().describe('Which disc (medium), from 1'),
        position: z.number().describe('Its place on that disc, from 1'),
        number: z.string().describe('As printed: "3", or "A3" on vinyl'),
        title: z.string(),
        lengthMs: z.number().nullable().describe('Length in milliseconds'),
        isrc: z.string().nullable().describe("The recording's ISRC"),
    })
    .openapi('AlbumTrack', { additionalProperties: false })

/** An album with its track list: what get returns. */
export const AlbumWithTracksSchema = z
    .object({
        ...albumFields,
        tracks: z
            .array(AlbumTrackSchema)
            .describe(
                'In disc then position order, from MusicBrainz. Empty until the album has a MusicBrainz id and its tracks are fetched',
            ),
    })
    .openapi('AlbumWithTracks', {
        description: 'An album with its artists and track list',
        additionalProperties: false,
    })
