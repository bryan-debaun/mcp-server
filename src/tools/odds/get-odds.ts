import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { eventOdds, sportOdds } from '../../odds/analysis'
import { registerOddsTool } from './register'
import { GetOddsInputSchema } from './schemas'

const name = 'get-odds'
const config = {
    title: 'Get Odds',
    description:
        "A game's odds across books (incl. DraftKings) for the given markets (The Odds API)",
    inputSchema: GetOddsInputSchema,
}

export function registerGetOddsTool(server: McpServer): void {
    registerOddsTool(
        server,
        name,
        config,
        ({ sport, markets, regions, eventId }: any) =>
            eventId
                ? eventOdds(sport, eventId, { markets, regions })
                : sportOdds(sport, { markets, regions }),
    )
}
