import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { listSports } from '../../odds/analysis'
import { OddsSportsResponseSchema } from '../../odds/definition'
import { registerOddsTool } from './register'
import { ListSportsInputSchema } from './schemas'

const name = 'list-sports'
const config = {
    title: 'List Sports',
    description: 'List in-season sports and their keys (The Odds API)',
    inputSchema: ListSportsInputSchema,
    outputSchema: OddsSportsResponseSchema.loose(),
}

export function registerListSportsTool(server: McpServer): void {
    registerOddsTool(server, name, config, () => listSports())
}
