import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createServices, type Services } from '../../composition'
import { kinds } from '../../kinds/index'
// Article tools
import {
    registerCreateArticleTool,
    registerDeleteArticleTool,
    registerGetArticleTool,
    registerListArticlesTool,
    registerUpdateArticleTool,
} from './articles/index'
// Author tools
import {
    registerCreateAuthorTool,
    registerDeleteAuthorTool,
    registerGetAuthorTool,
    registerListAuthorsTool,
    registerUpdateAuthorTool,
} from './authors/index'
// Bet tools (sports-betting tracker)
import {
    registerBetAnalyticsTool,
    registerCreateBetTool,
    registerDeleteBetTool,
    registerGetBetTool,
    registerListBetsTool,
    registerPrepareBetSlipTool,
    registerSettleBetTool,
    registerUpdateBetTool,
} from './bets/index'
// Book tools
import { registerBookTools } from './books/index'
// ContentCreator tools
import {
    registerCreateContentCreatorTool,
    registerDeleteContentCreatorTool,
    registerGetContentCreatorTool,
    registerListContentCreatorsTool,
    registerUpdateContentCreatorTool,
} from './content-creators/index'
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
// VideoGame tools
import {
    registerCreateVideoGameTool,
    registerDeleteVideoGameTool,
    registerGetVideoGameTool,
    registerListVideoGamesTool,
    registerUpdateVideoGameTool,
} from './videogames/index'

/**
 * `services` carries the use cases that no longer reach for the database
 * client themselves: Books (#228) and every registered kind (#229).
 * Defaults to production wiring.
 */
export function registerDbTools(
    server: McpServer,
    services: Services = createServices(),
): void {
    // User tools
    registerListUsersTool(server)
    registerGetUserTool(server)

    // Book tools
    registerBookTools(server, services.books)

    // Author tools
    registerCreateAuthorTool(server)
    registerUpdateAuthorTool(server)
    registerDeleteAuthorTool(server)
    registerGetAuthorTool(server)
    registerListAuthorsTool(server)

    // Every registered kind's tools (src/kinds/index.ts, #229)
    for (const kind of kinds) kind.registerTools(server, services)

    // VideoGame tools
    registerCreateVideoGameTool(server)
    registerGetVideoGameTool(server)
    registerListVideoGamesTool(server)
    registerUpdateVideoGameTool(server)
    registerDeleteVideoGameTool(server)

    // ContentCreator tools
    registerCreateContentCreatorTool(server)
    registerGetContentCreatorTool(server)
    registerListContentCreatorsTool(server)
    registerUpdateContentCreatorTool(server)
    registerDeleteContentCreatorTool(server)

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

    // Bet tools (sports-betting tracker)
    registerCreateBetTool(server)
    registerUpdateBetTool(server)
    registerGetBetTool(server)
    registerListBetsTool(server)
    registerDeleteBetTool(server)
    registerSettleBetTool(server)
    registerBetAnalyticsTool(server)
    registerPrepareBetSlipTool(server)
}
