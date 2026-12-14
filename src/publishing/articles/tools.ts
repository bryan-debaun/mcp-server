// The article tools, over the article use cases (#243) rather than the
// database client. Names, inputs and output text are as they were. A tool's
// `status` is taken as given, as before: MCP callers already hold the
// gateway key.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Services } from '../../composition'
import {
    CreateArticleInputSchema,
    DeleteArticleInputSchema,
    GetArticleInputSchema,
    ListArticlesInputSchema,
    UpdateArticleInputSchema,
} from '../../tools/db/articles/schemas'
import { registerTool } from '../../tools/registration'
import { toolResult as result } from '../../tools/results'
import { ArticleSchema, ListArticlesResponseSchema } from './definition'

// The REST contract's schemas, loose so a client checking results against
// them accepts a field the contract doesn't name yet (#206).
const article = ArticleSchema.loose()

export function registerArticleTools(
    server: McpServer,
    services: Services,
): void {
    const articles = () => services.articles

    registerTool(
        server,
        'create-article',
        {
            title: 'Create Article',
            description: 'Create a new article (admin only)',
            inputSchema: CreateArticleInputSchema,
            outputSchema: article,
        },
        (args) => result(() => articles().create(args)),
    )
    registerTool(
        server,
        'update-article',
        {
            title: 'Update Article',
            description: 'Update an existing article by slug (admin only)',
            inputSchema: UpdateArticleInputSchema,
            outputSchema: article,
        },
        ({ slug, ...fields }) => result(() => articles().update(slug, fields)),
    )
    registerTool(
        server,
        'delete-article',
        {
            title: 'Delete Article',
            description: 'Delete an article by slug (admin only)',
            inputSchema: DeleteArticleInputSchema,
            outputSchema: z.object({ message: z.string(), article }),
        },
        ({ slug }) =>
            result(async () => ({
                message: 'Article deleted successfully',
                article: await articles().remove(slug),
            })),
    )
    registerTool(
        server,
        'get-article',
        {
            title: 'Get Article',
            description:
                'Get an article by slug. Returns only published unless an admin context requests drafts.',
            inputSchema: GetArticleInputSchema,
            outputSchema: article,
        },
        ({ slug, status }) => result(() => articles().get(slug, status)),
    )
    registerTool(
        server,
        'list-articles',
        {
            title: 'List Articles',
            description:
                'List articles. Returns only published unless an admin context requests drafts.',
            inputSchema: ListArticlesInputSchema,
            outputSchema: ListArticlesResponseSchema.extend({
                articles: z.array(article),
                limit: z.number(),
                offset: z.number(),
            }).loose(),
        },
        (args) => result(() => articles().list(args)),
    )
}
