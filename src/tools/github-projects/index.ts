import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerBulkSetProjectFieldValuesTool } from './bulk-set-project-field-values'
import { registerCreateIssueInProjectTool } from './create-issue-in-project'
import { registerCreateProjectFieldTool } from './create-project-field'
import { registerDeleteProjectFieldTool } from './delete-project-field'
import { registerGetProjectFieldsTool } from './get-project-fields'
import { registerGetProjectStatusOptionsTool } from './get-project-status-options'
import { registerListProjectItemsTool } from './list-project-items'
import { registerSetProjectFieldValueTool } from './set-project-field-value'
import { registerUpdateProjectFieldTool } from './update-project-field'

/**
 * Registers all GitHub Projects V2 tools with the MCP server.
 */
export function registerGitHubProjectsTools(server: McpServer): void {
    // Field management (CRUD)
    registerGetProjectFieldsTool(server)
    registerCreateProjectFieldTool(server)
    registerUpdateProjectFieldTool(server)
    registerDeleteProjectFieldTool(server)

    // Value operations
    registerSetProjectFieldValueTool(server)
    registerBulkSetProjectFieldValuesTool(server)

    // Board visibility
    registerListProjectItemsTool(server)
    registerGetProjectStatusOptionsTool(server)

    // Atomic workflows
    registerCreateIssueInProjectTool(server)
}
