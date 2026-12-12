import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerCloseIssueTool } from './close-issue'
import { registerCreateIssueTool } from './create-issue'
import { registerGetIssueTool } from './get-issue'
import { registerGetOpenIssuesTool } from './get-open-issues'
import { registerListLabelsTool } from './list-labels'
import { registerUpdateIssueTool } from './update-issue'

/**
 * Registers all GitHub Issues tools with the MCP server.
 */
export function registerGitHubIssuesTools(server: McpServer): void {
    registerGetOpenIssuesTool(server)
    registerGetIssueTool(server)
    registerCreateIssueTool(server)
    registerUpdateIssueTool(server)
    registerCloseIssueTool(server)
    registerListLabelsTool(server)
}
