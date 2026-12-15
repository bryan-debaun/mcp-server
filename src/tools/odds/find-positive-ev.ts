import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { findPositiveEv } from '../../odds/analysis'
import { PositiveEvResponseSchema } from '../../odds/definition'
import { registerOddsTool } from './register'
import { FindPositiveEvInputSchema } from './schemas'

const name = 'find-positive-ev'
const config = {
    title: 'Find +EV',
    description:
        'Scan a sport for prices that beat the no-vig consensus across books (positive expected value)',
    inputSchema: FindPositiveEvInputSchema,
    outputSchema: PositiveEvResponseSchema.loose(),
}

export function registerFindPositiveEvTool(server: McpServer): void {
    registerOddsTool(
        server,
        name,
        config,
        ({ sport, markets, regions, threshold }: any) =>
            findPositiveEv(sport, { markets, regions }, threshold),
    )
}
