// The résumé tools (#147), over the résumé use cases (#243) rather than the
// database client. Names, inputs and output shapes are as they were.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Services } from '../../composition'
import {
    GetResumeInputSchema,
    UpdateResumeInputSchema,
} from '../../tools/db/resume/schemas'
import { registerTool } from '../../tools/registration'
import { toolResult as result } from '../../tools/results'
import { ResumeResponseSchema } from './definition'

// The REST contract's schema, loose like the kinds' outputs (#206).
const output = ResumeResponseSchema.loose()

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
            outputSchema: output,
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
            outputSchema: output,
        },
        ({ document }) => result(() => resume().replace(document)),
    )
}
