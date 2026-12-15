import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { recentScores } from '../../odds/analysis'
import { ScoresResponseSchema } from '../../odds/definition'
import { registerOddsTool } from './register'
import { GetScoresInputSchema } from './schemas'

const name = 'get-scores'
const config = {
    title: 'Get Scores',
    description:
        'Recent + upcoming scores for a sport (results feed) — use to reconcile/settle pending bets',
    inputSchema: GetScoresInputSchema,
    outputSchema: ScoresResponseSchema.loose(),
}

export function registerGetScoresTool(server: McpServer): void {
    registerOddsTool(server, name, config, (args: any) =>
        recentScores(args.sport, args.daysFrom),
    )
}
