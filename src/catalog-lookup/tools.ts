// The catalog tools (#285): the suggest and lookup routes' work, for MCP
// clients adding to the library. Nothing is saved; a draft's fields go into
// the kind's create tool.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Services } from '../composition'
import { registerTool } from '../tools/registration'
import {
    createErrorResult,
    createSuccessResult,
    toolResult,
} from '../tools/results'
import {
    LookupTitleInput,
    SuggestionsResponseSchema,
    SuggestTitlesInput,
} from './definition'

export function registerCatalogLookupTools(
    server: McpServer,
    services: Services,
): void {
    registerTool(
        server,
        'suggest-titles',
        {
            title: 'Suggest Titles',
            description:
                "Find a book (Open Library), movie (TMDB), video game (IGDB) or album (MusicBrainz) by title, before adding it. Returns up to 8 candidates; pass one's lookupId to lookup-title. Nothing is saved.",
            inputSchema: SuggestTitlesInput,
            outputSchema: SuggestionsResponseSchema.loose(),
        },
        ({ kind, query }) =>
            toolResult(async () => ({
                suggestions: await services.catalog.suggest(kind, query),
            })),
    )
    registerTool(
        server,
        'lookup-title',
        {
            title: 'Look Up Title',
            description:
                "One book, movie, video game or album from its catalog, as a draft of the create tool's input: title, description, dates, ids, and credits by name to match against the library's authors and artists. Nothing is saved.",
            inputSchema: LookupTitleInput,
        },
        // No output schema: the draft is a different object for each kind,
        // and an output schema must be one object (#206).
        async ({ kind, id }) => {
            try {
                return createSuccessResult(
                    await services.catalog.lookup(kind, id),
                )
            } catch (error) {
                return createErrorResult(error)
            }
        },
    )
}
