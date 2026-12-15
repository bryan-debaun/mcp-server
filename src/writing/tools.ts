// The writing tools: Claude reads the manuscript as it stands on `main`, and
// proposes edits on the suggestions branch for the author to review.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Services } from '../composition'
import { registerTool } from '../tools/registration'
import { toolResult } from '../tools/results'

const path = z
    .string()
    .min(1)
    .describe('The file, as list-writing-files gives it')

export function registerWritingTools(
    server: McpServer,
    { writing }: Services,
): void {
    registerTool(
        server,
        'list-writing-files',
        {
            title: 'List Writing Files',
            description:
                "The Markdown files of the author's manuscript, as they are now.",
            inputSchema: {},
            outputSchema: z
                .object({
                    files: z.array(
                        z.object({
                            path: z.string(),
                            size: z.number().describe('In bytes'),
                        }),
                    ),
                })
                .loose(),
        },
        () =>
            toolResult(async () => ({
                files: await writing.listFiles(),
            })),
    )

    registerTool(
        server,
        'read-writing-file',
        {
            title: 'Read Writing File',
            description:
                "One file of the manuscript, whole: the author's current text, without any pending proposals.",
            inputSchema: { path },
            outputSchema: z
                .object({ path: z.string(), text: z.string() })
                .loose(),
        },
        (args) => toolResult(() => writing.readFile(args.path)),
    )

    registerTool(
        server,
        'search-writing',
        {
            title: 'Search Writing',
            description:
                "Finds a word or phrase across the author's current manuscript. Plain text, within one line (a paragraph is one line); ignores case and curly or straight quotes.",
            inputSchema: {
                query: z.string().trim().min(1),
                limit: z
                    .number()
                    .int()
                    .min(1)
                    .max(200)
                    .default(50)
                    .describe('The most matches to return'),
            },
            outputSchema: z
                .object({
                    matches: z.array(
                        z.object({
                            path: z.string(),
                            line: z.number(),
                            excerpt: z
                                .string()
                                .describe(
                                    'The match and its surroundings, verbatim',
                                ),
                        }),
                    ),
                    total: z
                        .number()
                        .describe('How many matches there are in all'),
                })
                .loose(),
        },
        ({ query, limit }) => toolResult(() => writing.search(query, limit)),
    )

    registerTool(
        server,
        'propose-writing-edit',
        {
            title: 'Propose Writing Edit',
            description:
                "Proposes one edit to the manuscript: a find and replace in one file, committed to the suggestions branch for the author to review. The author's own text is never changed. Keep each proposal to one change, so it can be judged alone.",
            inputSchema: {
                path,
                find: z
                    .string()
                    .min(1)
                    .describe(
                        'The text to change, copied exactly, punctuation and quotes included. It must occur once in the file: include enough around it',
                    ),
                replace: z
                    .string()
                    .describe('What to put there. Empty removes the text'),
                reason: z
                    .string()
                    .trim()
                    .min(1)
                    .describe(
                        'Why, for the author: it becomes the commit message',
                    ),
            },
            outputSchema: z
                .object({
                    path: z.string(),
                    branch: z.string(),
                    commit: z.string(),
                    url: z.string(),
                })
                .loose(),
        },
        (args) => toolResult(() => writing.proposeEdit(args)),
    )

    registerTool(
        server,
        'list-writing-proposals',
        {
            title: 'List Writing Proposals',
            description:
                "The edits waiting for the author's review: each proposal with its reason, and the changes they add up to as a diff against the current text.",
            inputSchema: {},
            outputSchema: z
                .object({
                    proposals: z.array(
                        z.object({
                            commit: z.string(),
                            reason: z.string(),
                            proposedAt: z.string().nullable(),
                            url: z.string(),
                        }),
                    ),
                    changes: z.array(
                        z.object({
                            path: z.string(),
                            additions: z.number(),
                            deletions: z.number(),
                            diff: z
                                .string()
                                .nullable()
                                .describe('Null when too large to show'),
                        }),
                    ),
                    url: z.string().describe('Where to review them on GitHub'),
                })
                .loose(),
        },
        () => toolResult(() => writing.listProposals()),
    )
}
