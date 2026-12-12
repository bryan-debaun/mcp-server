import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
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
import {
    registerCreateBookTool,
    registerDeleteBookTool,
    registerGetBookTool,
    registerListBooksTool,
    registerUpdateBookTool,
} from './books/index'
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
// Movie tools
import {
    registerCreateMovieTool,
    registerDeleteMovieTool,
    registerGetMovieTool,
    registerListMoviesTool,
    registerUpdateMovieTool,
} from './movies/index'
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

export function registerDbTools(server: McpServer): void {
    // User tools
    registerListUsersTool(server)
    registerGetUserTool(server)

    // Book tools
    registerCreateBookTool(server)
    registerUpdateBookTool(server)
    registerDeleteBookTool(server)
    registerGetBookTool(server)
    registerListBooksTool(server)

    // Author tools
    registerCreateAuthorTool(server)
    registerUpdateAuthorTool(server)
    registerDeleteAuthorTool(server)
    registerGetAuthorTool(server)
    registerListAuthorsTool(server)

    // Movie tools
    registerCreateMovieTool(server)
    registerUpdateMovieTool(server)
    registerDeleteMovieTool(server)
    registerGetMovieTool(server)
    registerListMoviesTool(server)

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
