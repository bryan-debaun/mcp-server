import { describe, expect, it, vi } from 'vitest'

const at = new Date('2026-12-01T10:00:00.000Z')
vi.mock('../../../src/db/index', () => ({
    prisma: {
        profile: {
            findMany: async () => [
                {
                    id: 'p_1',
                    issuer: null,
                    externalId: null,
                    email: 'u1@example.com',
                    name: null,
                    isAdmin: true,
                    createdAt: at,
                    updatedAt: at,
                },
            ],
        },
    },
}))

import { registerListUsersTool } from '../../../src/tools/db/list-users'
import { connectTools } from '../../support/tool-harness'

describe('db list-users tool', () => {
    it('returns the profiles as an object, dates as ISO strings', async () => {
        const call = await connectTools(registerListUsersTool)
        const res = await call('list-users')
        expect(res.structured).toEqual({
            users: [
                {
                    id: 'p_1',
                    issuer: null,
                    externalId: null,
                    email: 'u1@example.com',
                    name: null,
                    isAdmin: true,
                    createdAt: at.toISOString(),
                    updatedAt: at.toISOString(),
                },
            ],
        })
    })
})
