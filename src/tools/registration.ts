import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { type ZodRawShape, z } from 'zod'

/**
 * Configuration for an MCP tool — mirrors the shape the SDK's `registerTool`
 * accepts. `inputSchema` is a Zod raw shape (a plain object of Zod types).
 */
export interface ToolDefinition {
    title?: string
    description: string
    /**
     * The tool's arguments, as a raw shape. `registerTool` makes it strict: an
     * argument the shape doesn't name is refused rather than dropped (#178).
     */
    inputSchema?: ZodRawShape
    /**
     * What a successful call returns. When set, the handler must also return
     * the value as `structuredContent`; the SDK checks it against this.
     */
    outputSchema?: ZodRawShape | z.ZodObject
}

/** A tool handler: takes validated args, returns an MCP tool result. */
export type ToolHandler = (args: any) => Promise<CallToolResult>

/**
 * Typed wrapper over `McpServer.registerTool`, and the one place every tool is
 * registered.
 *
 * The SDK's `registerTool` is heavily overloaded and its generic inference
 * fights a plain `ZodRawShape` config + loosely-typed handler, which is why
 * every tool previously called `(server as any).registerTool(...)`. This helper
 * centralizes that single cast so individual tools get full type-checking on
 * their `name`, `config`, and `handler` instead of opting out with `as any`.
 *
 * It also sets the input policy for every tool: strict. Handed a raw shape,
 * the SDK builds a plain `z.object`, which under Zod 4 strips unknown keys and
 * publishes no `additionalProperties: false`. A misspelled argument
 * (`ratng: 5`) would then vanish and the call succeed without it. Wrapping the
 * shape in `z.strictObject` makes the call fail with "Unrecognized key" and
 * tells clients, through the listed schema, that nothing else is accepted.
 *
 * Only a defined `inputSchema` is wrapped: the SDK calls a tool without one
 * as `handler(extra)` rather than `handler(args, extra)`, so giving such a
 * tool an empty strict schema would change what its handler receives.
 */
export function registerTool(
    server: McpServer,
    name: string,
    config: ToolDefinition,
    handler: ToolHandler,
): void {
    const strict =
        config.inputSchema === undefined
            ? config
            : { ...config, inputSchema: z.strictObject(config.inputSchema) }
    ;(server as any).registerTool(name, strict, handler)
}
