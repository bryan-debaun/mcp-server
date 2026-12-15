// The Artist kind's Zod shapes (#279): the tool inputs and the published
// resource. New in the contract, so the REST bodies and query are the
// factory's defaults: the tool inputs made strict, the filter plus paging.

import { z } from 'zod'
import '../../openapi/extend'
import { ShownRatingSchema } from '../../tools/db/rating'

const SPOTIFY_ID =
    'Spotify artist id, `spotify:artist:` URI or open.spotify.com link; stored as the id. Unique'
const IMAGE_URL = 'Picture URL (http or https)'
const WEBSITE = 'Website URL (http or https)'

export const CreateArtistInput = {
    name: z.string().describe('Artist or band name'),
    bio: z.string().optional().describe('About the artist'),
    website: z.string().optional().describe(WEBSITE),
    imageUrl: z.string().optional().describe(IMAGE_URL),
    spotifyId: z.string().optional().describe(SPOTIFY_ID),
}

/** Without `id`: the factory adds it. */
export const UpdateArtistInput = {
    name: z.string().optional().describe('Artist or band name'),
    bio: z
        .string()
        .nullable()
        .optional()
        .describe('About the artist. Null clears it'),
    website: z
        .string()
        .nullable()
        .optional()
        .describe(`${WEBSITE}. Null clears it`),
    imageUrl: z
        .string()
        .nullable()
        .optional()
        .describe(`${IMAGE_URL}. Null clears it`),
    spotifyId: z
        .string()
        .nullable()
        .optional()
        .describe(`${SPOTIFY_ID}. Null clears it`),
}

/** Without `limit`/`offset`: the factory adds them. */
export const ArtistFilterInput = {
    search: z.string().optional().describe('Search in name and bio'),
}

/** An artist as the API publishes it, with their albums. */
export const ArtistSchema = z
    .object({
        id: z.number(),
        name: z.string(),
        bio: z.string().optional(),
        website: z.string().optional(),
        imageUrl: z.string().optional(),
        spotifyId: z.string().optional(),
        rating: ShownRatingSchema.describe(
            'The newest rating given in their reviews',
        ),
        review: z
            .string()
            .nullable()
            .describe('The newest text written in their reviews'),
        ratedAt: z.string().nullable().describe('When that rating was given'),
        albums: z
            .array(z.object({ id: z.number(), title: z.string() }))
            .describe('Albums crediting the artist, by title'),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .openapi('Artist', {
        description:
            'A musician or band, rated and reviewed through its reviews, with the albums crediting it',
        additionalProperties: false,
    })
