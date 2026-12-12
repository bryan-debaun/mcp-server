import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerBuildParlayTool } from './build-parlay'
import { registerDevigTool } from './devig'
import { registerFindArbitrageTool } from './find-arbitrage'
import { registerFindPositiveEvTool } from './find-positive-ev'
import { registerGetOddsTool } from './get-odds'
import { registerGetScoresTool } from './get-scores'
import { registerListEventsTool } from './list-events'
import { registerListSportsTool } from './list-sports'

/** Register the odds-analysis tool suite (#129, #130). */
export function registerOddsTools(server: McpServer): void {
    registerListSportsTool(server)
    registerListEventsTool(server)
    registerGetOddsTool(server)
    registerGetScoresTool(server)
    registerDevigTool(server)
    registerFindPositiveEvTool(server)
    registerFindArbitrageTool(server)
    registerBuildParlayTool(server)
}
