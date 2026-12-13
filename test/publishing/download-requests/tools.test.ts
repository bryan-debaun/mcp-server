import { beforeEach, describe, expect, it } from 'vitest'
import { createServices } from '../../../src/composition'
import { createMemoryDownloadRequestRepository } from '../../../src/publishing/download-requests/memory-repository'
import { registerDownloadRequestTools } from '../../../src/publishing/download-requests/tools'

// The résumé download-request tools (#139, #145) over the use cases (#243),
// on an in-memory store and a clock the tests move: what they used to do
// against the database.
const START = new Date('2026-12-12T20:00:00.000Z')
const HOUR = 60 * 60 * 1000
let now: Date

type Handler = (args: any) => Promise<any>
let handlers: Map<string, Handler>

beforeEach(() => {
    now = START
    const clock = () => now
    handlers = new Map()
    const server: any = {
        registerTool: (name: string, _cfg: unknown, handler: Handler) =>
            handlers.set(name, handler),
    }
    registerDownloadRequestTools(
        server,
        createServices({
            clock,
            downloadRequests: createMemoryDownloadRequestRepository(clock),
        }),
    )
})

async function call(name: string, args: object) {
    const res = await handlers.get(name)!(args)
    const text: string = res.content[0].text
    return {
        isError: !!res.isError,
        data: res.isError ? text : JSON.parse(text),
    }
}

const user = { userId: 'u1', userEmail: 'u1@example.test' }

async function approvedRequest() {
    const { data } = await call('create-resume-download-request', user)
    await call('approve-resume-download-request', { id: data.id })
    return data.id as string
}

describe('create (quota)', () => {
    it('creates a pending request when under quota', async () => {
        const { data } = await call('create-resume-download-request', {
            ...user,
            reason: 'hiring',
        })
        expect(data).toMatchObject({
            ...user,
            reason: 'hiring',
            status: 'pending',
            downloadCount: 0,
            createdAt: START.toISOString(),
            approvedAt: null,
            expiresAt: null,
        })
    })

    it('refuses the fourth request in 30 days, and allows it once the first ages out', async () => {
        for (let i = 0; i < 3; i++) {
            expect(
                (await call('create-resume-download-request', user)).isError,
            ).toBe(false)
        }
        expect(await call('create-resume-download-request', user)).toEqual({
            isError: true,
            data: 'Error: Quota exceeded: at most 3 résumé-download requests per 30 days',
        })
        expect(
            (
                await call('create-resume-download-request', {
                    userId: 'u2',
                    userEmail: 'u2@example.test',
                })
            ).isError,
        ).toBe(false)
        now = new Date(START.getTime() + 30 * 24 * HOUR + 1)
        expect(
            (await call('create-resume-download-request', user)).isError,
        ).toBe(false)
    })
})

describe('list and get (lazy expiry)', () => {
    it('shows an approval past its window as expired, while filtering on the stored status', async () => {
        const id = await approvedRequest()
        now = new Date(START.getTime() + 73 * HOUR)
        const { data } = await call('list-resume-download-requests', {
            status: 'approved',
        })
        expect(data).toMatchObject({ total: 1, limit: 50, offset: 0 })
        expect(data.requests[0]).toMatchObject({ id, status: 'expired' })
        expect(
            (await call('get-resume-download-request', { id })).data.status,
        ).toBe('expired')
    })

    it('applies no status filter for status=all', async () => {
        await approvedRequest()
        await call('create-resume-download-request', user)
        const { data } = await call('list-resume-download-requests', {
            status: 'all',
        })
        expect(data.requests.map((r: any) => r.status)).toEqual([
            'pending',
            'approved',
        ])
    })

    it('get does not find a missing request', async () => {
        expect(
            await call('get-resume-download-request', { id: 'nope' }),
        ).toEqual({
            isError: true,
            data: 'Error: Resume download request not found',
        })
    })
})

describe('approve and deny', () => {
    it('approve opens a 72-hour window and keeps the note', async () => {
        const { data: created } = await call(
            'create-resume-download-request',
            user,
        )
        const { data } = await call('approve-resume-download-request', {
            id: created.id,
            adminNote: 'ok',
        })
        expect(data).toMatchObject({
            status: 'approved',
            adminNote: 'ok',
            approvedAt: START.toISOString(),
            expiresAt: '2026-12-15T20:00:00.000Z',
        })
    })

    it('decides only a pending request', async () => {
        const id = await approvedRequest()
        expect(await call('approve-resume-download-request', { id })).toEqual({
            isError: true,
            data: 'Error: Cannot approve a request that is approved',
        })
        expect(
            (await call('deny-resume-download-request', { id })).data,
        ).toMatch(/Cannot deny a request that is approved/)
    })

    it('deny marks a pending request denied', async () => {
        const { data: created } = await call(
            'create-resume-download-request',
            user,
        )
        const { data } = await call('deny-resume-download-request', {
            id: created.id,
        })
        expect(data.status).toBe('denied')
    })
})

describe('record-download (cap #145)', () => {
    it('counts three downloads, fulfils on the third, then refuses', async () => {
        const id = await approvedRequest()
        const counts = []
        for (let i = 0; i < 3; i++) {
            const { data } = await call('record-resume-download', { id })
            counts.push([data.downloadCount, data.status])
        }
        expect(counts).toEqual([
            [1, 'approved'],
            [2, 'approved'],
            [3, 'fulfilled'],
        ])
        expect(await call('record-resume-download', { id })).toEqual({
            isError: true,
            data: 'Error: Download cap reached',
        })
    })

    it('refuses once the window has closed', async () => {
        const id = await approvedRequest()
        now = new Date(START.getTime() + 72 * HOUR)
        expect(await call('record-resume-download', { id })).toEqual({
            isError: true,
            data: 'Error: Download window has expired',
        })
    })

    it('refuses a missing request', async () => {
        expect(await call('record-resume-download', { id: 'nope' })).toEqual({
            isError: true,
            data: 'Error: Resume download request not found',
        })
    })
})
