import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { z } from 'zod'
import { registerTool, type ToolDefinition } from '../registration'
import { toolResult } from '../results'

/**
 * Register an odds tool whose work is one call into `src/odds/analysis` (or
 * the pure math). Its result is checked against `outputSchema`, the same shape
 * as the matching REST route's response (`src/odds/definition.ts`), and comes
 * back as `structuredContent` as well as text (#293). A failure becomes an
 * error result carrying the message and a code.
 *
 * The result goes through `outputSchema.parse` first. Several tools pass The
 * Odds API's objects straight through, and the published schema closes every
 * nested object (`additionalProperties: false`), so a field the API adds one
 * day would fail the client's check and turn every call into an error. Parsing
 * drops keys the schema doesn't name; a missing or mistyped field still fails,
 * with Zod's message naming it.
 */
export function registerOddsTool(
    server: McpServer,
    name: string,
    config: ToolDefinition & { outputSchema: z.ZodObject },
    run: (args: any) => Promise<object>,
): void {
    registerTool(server, name, config, (args: any) =>
        toolResult(async () => config.outputSchema.parse(await run(args))),
    )
}
