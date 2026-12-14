import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { prisma } from '../../db/index'
import { registerTool } from '../registration'
import { toolResult } from '../results'
import { ListUsersInputSchema, ProfileSchema, toProfile } from './schemas'

const name = 'list-users'
const config = {
    title: 'List Users',
    description: 'List users in the database',
    inputSchema: ListUsersInputSchema,
    // Structured content must be an object, so the list is wrapped (#206).
    outputSchema: z.object({ users: z.array(ProfileSchema) }),
}

export function registerListUsersTool(server: McpServer): void {
    registerTool(server, name, config, () =>
        toolResult(async () => {
            const rows = await prisma.profile.findMany({
                orderBy: { createdAt: 'asc' },
            })
            return { users: rows.map(toProfile) }
        }),
    )
}
