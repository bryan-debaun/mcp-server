import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createServices, type Services } from '../composition'
import { registerDbTools } from './db/index'
import { registerGitHubIssuesTools } from './github-issues/index'
import { registerGitHubProjectsTools } from './github-projects/index'
import { registerOddsTools } from './odds/index'

/**
 * Registers all tool categories with the MCP server.
 * This is the central aggregator for tool registration.
 *
 * To add a new tool category:
 * 1. Create a new folder under src/tools/
 * 2. Implement the tools following the pattern in github-issues/
 * 3. Import and call the registration function here
 */
export function registerTools(
    server: McpServer,
    services: Services = createServices(),
): void {
    // GitHub Issues tools
    registerGitHubIssuesTools(server)

    // GitHub Projects V2 tools
    registerGitHubProjectsTools(server)

    // Database tools
    registerDbTools(server, services)

    // Odds-analysis tools (The Odds API) — #129
    registerOddsTools(server)

    // Future tool categories can be added here:
    // registerGitTools(server);
}
