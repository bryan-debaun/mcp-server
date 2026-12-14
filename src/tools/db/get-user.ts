import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { prisma } from '../../db/index'
import { NotFoundError, ValidationError } from '../../domain/errors'
import { registerTool } from '../registration'
import { toolResult } from '../results'
import { GetUserInputSchema, ProfileSchema, toProfile } from './schemas'

const name = 'get-user'
const config = {
    title: 'Get User',
    description: 'Get a user by id or email',
    inputSchema: GetUserInputSchema,
    outputSchema: ProfileSchema,
}

export function registerGetUserTool(server: McpServer): void {
    registerTool(server, name, config, (args) =>
        toolResult(async () => {
            const { id, email } = args as { id?: string; email?: string }
            if (!id && !email) {
                throw new ValidationError(
                    'Invalid input: id or email is required',
                )
            }
            const user = await prisma.profile.findUnique({
                where: id ? { id } : { email },
            })
            // The email stays out of the error: it is personal data.
            if (!user) throw new NotFoundError('User', id ?? 'by email')
            return toProfile(user)
        }),
    )
}
