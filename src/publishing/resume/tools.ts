// The résumé tools (#147), over the résumé use cases (#243) rather than the
// database client. Names, inputs and output shapes are as they were.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { Services } from '../../composition'
import {
    GetResumeInputSchema,
    UpdateResumeInputSchema,
} from '../../tools/db/resume/schemas'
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

export function registerResumeTools(
    server: McpServer,
    services: Services,
): void {
    const resume = () => services.resume

    registerTool(
        server,
        'get-resume',
        {
            title: 'Get Résumé',
            description:
                'Get the singleton résumé document. Public reads omit basics.privateContact; ' +
                'pass includePrivate=true (admin / server-to-server) to include it.',
            inputSchema: GetResumeInputSchema,
        },
        ({ includePrivate }) =>
            result(() =>
                resume().get({ includePrivate: includePrivate === true }),
            ),
    )
    registerTool(
        server,
        'update-resume',
        {
            title: 'Update Résumé',
            description:
                'Replace the singleton résumé document (admin). Validates the top-level ' +
                'JSON Resume shape (basics + work/education/skills/projects).',
            inputSchema: UpdateResumeInputSchema,
        },
        ({ document }) => result(() => resume().replace(document)),
    )
}
