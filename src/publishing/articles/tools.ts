// The article tools, over the article use cases (#243) rather than the
// database client. Names, inputs and output text are as they were. A tool's
// `status` is taken as given, as before: MCP callers already hold the
// gateway key.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { Services } from '../../composition'
import {
    CreateArticleInputSchema,
    DeleteArticleInputSchema,
    GetArticleInputSchema,
    ListArticlesInputSchema,
    UpdateArticleInputSchema,
} from '../../tools/db/articles/schemas'
import { registerTool } from '../../tools/registration'
import { createErrorResult, createSuccessResult } from '../../tools/results'

async function result(fn: () => Promise<unknown>): Promise<CallToolResult> {
    try {
        return createSuccessResult(await fn())
    } catch (error) {
        return createErrorResult(
            error instanceof Error ? error.message : String(error),
        )
    }
}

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
        },
        (args) => result(() => articles().list(args)),
    )
}
