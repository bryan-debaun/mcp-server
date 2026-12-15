import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { eventOdds, sportOdds } from '../../odds/analysis'
import { SportOddsResponseSchema } from '../../odds/definition'
import { registerOddsTool } from './register'
import { GetOddsInputSchema } from './schemas'

const name = 'get-odds'
const config = {
    title: 'Get Odds',
    description:
        "A sport's upcoming games, or one game (with eventId), with odds across books (incl. DraftKings) for the given markets (The Odds API). Always { count, events }.",
    inputSchema: GetOddsInputSchema,
    outputSchema: SportOddsResponseSchema.loose(),
}

export function registerGetOddsTool(server: McpServer): void {
    registerOddsTool(
        server,
        name,
        config,
        async ({ sport, markets, regions, eventId }: any) =>
            eventId
                ? {
                      count: 1,
                      events: [
                          await eventOdds(sport, eventId, { markets, regions }),
                      ],
                  }
                : sportOdds(sport, { markets, regions }),
    )
}
