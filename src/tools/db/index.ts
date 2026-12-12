import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerBetTools } from '../../betting/tools'
import { createServices, type Services } from '../../composition'
import { kinds } from '../../kinds/index'
import { registerReviewTools } from '../../reviews/tools'
// Article tools
import {
    registerCreateArticleTool,
    registerDeleteArticleTool,
    registerGetArticleTool,
    registerListArticlesTool,
    registerUpdateArticleTool,
} from './articles/index'
// Bet tools (sports-betting tracker)
import { registerPrepareBetSlipTool } from './bets/index'
import { registerGetUserTool } from './get-user'
import { registerListUsersTool } from './list-users'
// Résumé content (singleton) tools (#147)
import { registerGetResumeTool, registerUpdateResumeTool } from './resume/index'
// Résumé-download-request tools (#139)
import {
    registerApproveResumeDownloadRequestTool,
    registerCreateResumeDownloadRequestTool,
    registerDenyResumeDownloadRequestTool,
    registerGetResumeDownloadRequestTool,
    registerListResumeDownloadRequestsTool,
    registerRecordResumeDownloadTool,
} from './resume-download-requests/index'

/**
 * `services` carries the use cases that no longer reach for the database
 * client themselves: every registered kind (#229, #230), reviews (#238)
 * and bets (#242).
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

    // Article tools
    registerCreateArticleTool(server)
    registerUpdateArticleTool(server)
    registerDeleteArticleTool(server)
    registerGetArticleTool(server)
    registerListArticlesTool(server)

    // Résumé-download-request tools (#139)
    registerCreateResumeDownloadRequestTool(server)
    registerListResumeDownloadRequestsTool(server)
    registerGetResumeDownloadRequestTool(server)
    registerApproveResumeDownloadRequestTool(server)
    registerDenyResumeDownloadRequestTool(server)
    registerRecordResumeDownloadTool(server)

    // Résumé content (singleton) tools (#147)
    registerGetResumeTool(server)
    registerUpdateResumeTool(server)

    // Bet tools (sports-betting tracker; use cases from #242)
    registerBetTools(server, services)
    registerPrepareBetSlipTool(server)
}
