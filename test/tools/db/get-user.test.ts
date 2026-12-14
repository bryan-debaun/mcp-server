import { beforeEach, describe, expect, it, vi } from 'vitest'

// A profile row as Prisma returns it: a string id (#151), dates as Dates.
const row = {
    id: 'p_2',
    issuer: 'https://auth.example.test',
    externalId: 'ext-2',
    email: 'found@example.com',
    name: 'Found',
    isAdmin: false,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: new Date('2026-12-02T10:00:00.000Z'),
}

const findUnique = vi.fn()
vi.mock('../../../src/db/index', () => ({
    prisma: { profile: { findUnique: (q: unknown) => findUnique(q) } },
}))

import { registerGetUserTool } from '../../../src/tools/db/get-user'
import { type CallTool, connectTools } from '../../support/tool-harness'

let call: CallTool
beforeEach(async () => {
    findUnique.mockReset()
    call = await connectTools(registerGetUserTool)
})

const profile = {
    ...row,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
}

describe('db get-user tool', () => {
    it('finds a profile by its string id, dates as ISO strings', async () => {
        findUnique.mockResolvedValue(row)
        const res = await call('get-user', { id: 'p_2' })
        expect(findUnique).toHaveBeenCalledWith({ where: { id: 'p_2' } })
        expect(res.structured).toEqual(profile)
    })

    it('finds a profile by email', async () => {
        findUnique.mockResolvedValue(row)
        const res = await call('get-user', { email: 'found@example.com' })
        expect(findUnique).toHaveBeenCalledWith({
            where: { email: 'found@example.com' },
        })
        expect(res.structured).toEqual(profile)
    })

    it('is not found without saying the email', async () => {
        findUnique.mockResolvedValue(null)
        const res = await call('get-user', { email: 'nobody@example.com' })
        expect(res).toMatchObject({ isError: true, code: 'NOT_FOUND' })
        expect(res.data).not.toContain('nobody@example.com')
    })

    it('needs an id or an email', async () => {
        const res = await call('get-user', {})
        expect(res).toMatchObject({ isError: true, code: 'VALIDATION' })
        expect(res.data).toContain('id or email is required')
        expect(findUnique).not.toHaveBeenCalled()
    })
})
