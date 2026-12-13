import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { registerTool } from '../registration'
import { createErrorResult, createSuccessResult } from '../results'

/**
 * Register an odds tool whose work is one call into `src/odds/analysis` (or
 * the pure math): its result is the tool's JSON, and any failure becomes an
 * error result carrying the message.
 */
export function registerOddsTool(
    server: McpServer,
    name: string,
    config: Parameters<typeof registerTool>[2],
    run: (args: any) => Promise<unknown>,
): void {
    registerTool(
        server,
        name,
        config,
        async (args: any): Promise<CallToolResult> => {
            try {
                return createSuccessResult(await run(args))
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error)
                return createErrorResult(message)
            }
        },
    )
}
