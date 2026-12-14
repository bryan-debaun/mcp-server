import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { prisma } from '../../db/index'
import { NotFoundError, ValidationError } from '../../domain/errors'
import { registerTool } from '../registration'
import { createErrorResult, createSuccessResult } from '../results'
import { GetUserInputSchema } from './schemas'

const name = 'get-user'
const config = {
    title: 'Get User',
    description: 'Get a user by id or email',
    inputSchema: GetUserInputSchema,
}

export function registerGetUserTool(server: McpServer): void {
    registerTool(
        server,
        name,
        config,
        async (args: any): Promise<CallToolResult> => {
            try {
                const { id, email } = args as { id?: number; email?: string }
                if (!id && !email) {
                    throw new ValidationError(
                        'Invalid input: id or email is required',
                    )
                }
                const user = await prisma.profile.findUnique({
                    where: id ? { id } : ({ email } as any),
                    include: { role: true },
                })
                // The email stays out of the error: it is personal data.
                if (!user) throw new NotFoundError('User', id ?? 'by email')
                return createSuccessResult(user)
            } catch (error) {
                return createErrorResult(error)
            }
        },
    )
}
