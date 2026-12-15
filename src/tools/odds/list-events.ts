import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { listEvents } from '../../odds/analysis'
import { OddsEventsResponseSchema } from '../../odds/definition'
import { registerOddsTool } from './register'
import { ListEventsInputSchema } from './schemas'

const name = 'list-events'
const config = {
    title: 'List Events',
    description: 'List upcoming events for a sport (The Odds API)',
    inputSchema: ListEventsInputSchema,
    outputSchema: OddsEventsResponseSchema.loose(),
}

export function registerListEventsTool(server: McpServer): void {
    registerOddsTool(server, name, config, (args: any) =>
        listEvents(args.sport),
    )
}
