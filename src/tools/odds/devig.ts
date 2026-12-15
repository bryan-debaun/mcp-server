import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { DevigResultSchema } from '../../odds/definition'
import { devig } from './odds-math'
import { registerOddsTool } from './register'
import { DevigInputSchema } from './schemas'

const name = 'devig'
const config = {
    title: 'Devig Market',
    description:
        'Strip the vig from a market: fair implied probabilities + the book hold (no API)',
    inputSchema: DevigInputSchema,
    outputSchema: DevigResultSchema.loose(),
}

export function registerDevigTool(server: McpServer): void {
    registerOddsTool(server, name, config, async (args: any) =>
        devig(args.oddsAmerican),
    )
}
