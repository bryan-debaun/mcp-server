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

/** An album as the API publishes it, with its artists. */
export const AlbumSchema = z
    .object({
        id: z.number(),
        title: z.string(),
        description: z.string().optional(),
        albumType: AlbumTypeSchema,
        spotifyId: z.string().optional(),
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
    })
    .openapi('Album', {
        description:
            'A music release: an album, EP, single, compilation or live record, with its artists',
        additionalProperties: false,
    })
