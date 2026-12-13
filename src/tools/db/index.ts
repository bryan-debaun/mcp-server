import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerBetTools } from '../../betting/tools'
import { createServices, type Services } from '../../composition'
import { kinds } from '../../kinds/index'
import { registerArticleTools } from '../../publishing/articles/tools'
import { registerDownloadRequestTools } from '../../publishing/download-requests/tools'
import { registerResumeTools } from '../../publishing/resume/tools'
import { registerReviewTools } from '../../reviews/tools'
// Bet tools (sports-betting tracker)
import { registerPrepareBetSlipTool } from './bets/index'
import { registerGetUserTool } from './get-user'
import { registerListUsersTool } from './list-users'

/**
 * `services` carries the use cases that no longer reach for the database
 * client themselves: every registered kind (#229, #230), reviews (#238)
 * bets (#242) and articles (#243).
 * Defaults to production wiring.
 */
export function registerDbTools(
    server: McpServer,
    services: Services = createServices(),
): void {
    // User tools
    registerListUsersTool(server)
    registerGetUserTool(server)

    // Every registered kind's tools (src/kinds/index.ts, #229)
    for (const kind of kinds) kind.registerTools(server, services)

    // Reviews of anything a kind registers (#238)
    registerReviewTools(
        server,
        services,
        kinds.map((kind) => kind.name),
    )

    // Article tools (#243)
    registerArticleTools(server, services)

    // Résumé-download-request tools (#139, #243)
    registerDownloadRequestTools(server, services)

    // Résumé content (singleton) tools (#147)
    registerResumeTools(server, services)

    // Bet tools (sports-betting tracker; use cases from #242)
    registerBetTools(server, services)
    registerPrepareBetSlipTool(server)
}
