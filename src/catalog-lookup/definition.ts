// The published shapes of the catalog suggestions and lookups (#285), for
// the REST routes and the MCP tools.

import { z } from 'zod'
import '../openapi/extend'
import { ALBUM_TYPES } from '../kinds/albums/domain'
import { DRAFT_PLATFORMS, LOOKUP_KINDS } from './domain'

const nullableString = z.string().nullable()

const SourceRefSchema = z
    .object({
        name: z
            .enum(['Open Library', 'TMDB', 'IGDB', 'MusicBrainz'])
            .describe('The catalog. Credit it wherever its data is shown.'),
        id: z.string().describe("The catalog's own id for the work"),
        url: z.string().describe("The work's page at the catalog"),
    })
    .openapi('CatalogSourceRef')

export const SuggestionSchema = z
    .object({
        lookupId: z
            .string()
            .describe(
                "What to pass to the kind's lookup: an ISBN, a TMDB id, an IGDB id or a MusicBrainz release-group id",
            ),
        title: z.string(),
        year: z.number().nullable(),
        credit: nullableString.describe(
            'Author, developer or artist, when the catalog says',
        ),
        imageUrl: nullableString.describe(
            'A small cover or poster. Album covers may be missing (a 404).',
        ),
        source: SourceRefSchema,
    })
    .openapi('CatalogSuggestion')

export const SuggestionsResponseSchema = z
    .object({ suggestions: z.array(SuggestionSchema) })
    .openapi('CatalogSuggestions')

export const SuggestQuerySchema = z.object({
    q: z
        .string()
        .describe(
            'What has been typed so far. Under 2 characters gives no suggestions.',
        ),
})

export const BookDraftSchema = z
    .object({
        title: z.string(),
        description: nullableString,
        isbn: z.string().describe('ISBN-13'),
        publishedAt: nullableString.describe(
            'ISO date of first publication when known, else of this edition. A year alone becomes January 1.',
        ),
        authors: z
            .array(z.string())
            .describe('By name; match them to authors in the library'),
        coverUrl: nullableString,
        source: SourceRefSchema,
    })
    .openapi('BookDraft')

export const MovieDraftSchema = z
    .object({
        title: z.string(),
        description: nullableString,
        releasedAt: nullableString.describe('ISO date'),
        tmdbId: z.string(),
        imdbId: nullableString,
        directors: z.array(z.string()),
        posterUrl: nullableString,
        source: SourceRefSchema,
    })
    .openapi('MovieDraft')

export const VideoGameDraftSchema = z
    .object({
        title: z.string(),
        description: nullableString,
        releasedAt: nullableString.describe('ISO date of first release'),
        igdbId: z.string(),
        platforms: z
            .array(z.enum(DRAFT_PLATFORMS))
            .describe('The ones the library records; others are left out'),
        developers: z.array(z.string()),
        coverUrl: nullableString,
        source: SourceRefSchema,
    })
    .openapi('VideoGameDraft')

export const AlbumDraftSchema = z
    .object({
        title: z.string(),
        albumType: z.enum(ALBUM_TYPES),
        releasedAt: nullableString.describe('ISO date of first release'),
        musicbrainzId: z.string().describe('The release group'),
        upc: nullableString.describe(
            'The barcode looked up by, when the lookup was by barcode or Spotify link',
        ),
        spotifyId: nullableString.describe(
            'The Spotify album looked up by, when the lookup was by Spotify link',
        ),
        artists: z
            .array(z.string())
            .describe('By name; match them to artists in the library'),
        coverUrl: nullableString.describe(
            'From the Cover Art Archive, only when it has one',
        ),
        source: SourceRefSchema,
    })
    .openapi('AlbumDraft')

// --- MCP tool inputs ---------------------------------------------------------

const KindEnum = z
    .enum(LOOKUP_KINDS)
    .describe('What is being added: book, movie, videogame or album')

export const SuggestTitlesInput = {
    kind: KindEnum,
    query: z.string().describe('A title, or the start of one'),
}

export const LookupTitleInput = {
    kind: KindEnum,
    id: z
        .string()
        .describe(
            "A suggestion's lookupId: an ISBN (10 or 13) for a book, a TMDB id for a movie, an IGDB id for a game, a MusicBrainz release-group id for an album. An album can also be found by its barcode (UPC or EAN) or its Spotify album link",
        ),
}
