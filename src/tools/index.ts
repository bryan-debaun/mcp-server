import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerCatalogLookupTools } from '../catalog-lookup/tools'
import { createServices, type Services } from '../composition'
import { registerWritingTools } from '../writing/tools'
import { registerDbTools } from './db/index'
import { registerOddsTools } from './odds/index'

/**
 * Registers all tool categories with the MCP server.
 * This is the central aggregator for tool registration.
 *
 * To add a new tool category:
 * 1. Create a new folder under src/tools/
 * 2. Implement the tools following the pattern in odds/
 * 3. Import and call the registration function here
 */
export function registerTools(
    server: McpServer,
    services: Services = createServices(),
): void {
    // Database tools
    registerDbTools(server, services)

    // Odds-analysis tools (The Odds API) — #129
    registerOddsTools(server)

    // Suggestions and drafts from outside catalogs — #285
    registerCatalogLookupTools(server, services)

    // The manuscript: read, search, propose edits
    registerWritingTools(server, services)
}
