import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { findArbitrageOpportunities } from '../../odds/analysis'
import { registerOddsTool } from './register'
import { FindArbitrageInputSchema } from './schemas'

const name = 'find-arbitrage'
const config = {
    title: 'Find Arbitrage',
    description:
        'Detect cross-book arbitrage on moneyline (h2h) markets — best price per outcome summing to <100% implied',
    inputSchema: FindArbitrageInputSchema,
}

export function registerFindArbitrageTool(server: McpServer): void {
    registerOddsTool(server, name, config, ({ sport, markets, regions }: any) =>
        findArbitrageOpportunities(sport, { markets, regions }),
    )
}
