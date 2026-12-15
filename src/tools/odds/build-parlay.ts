import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ParlayResultSchema } from '../../odds/definition'
import { buildParlay } from './odds-math'
import { registerOddsTool } from './register'
import { BuildParlayInputSchema } from './schemas'

const name = 'build-parlay'
const config = {
    title: 'Build Parlay',
    description:
        'Combine legs into a parlay: combined odds, implied/fair prob, EV — with an honest correlation/vig caveat (no API)',
    inputSchema: BuildParlayInputSchema,
    outputSchema: ParlayResultSchema.loose(),
}

export function registerBuildParlayTool(server: McpServer): void {
    registerOddsTool(server, name, config, async (args: any) =>
        buildParlay(args.legs),
    )
}
