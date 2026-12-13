import request from 'supertest'
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

// Pin the gateway key; see books-routes.test.ts for why.
const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})

afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

vi.mock('../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(),
    resolveAppRole: vi.fn(),
}))

import { resolveAppRole, verifyAccessToken } from '../../src/auth/jwt'
import { createServices } from '../../src/composition'
import type { DownloadRequestRepository } from '../../src/domain/publishing/download-request-repository'
import { createHttpApp } from '../../src/http/server'
import { createMemoryDownloadRequestRepository } from '../../src/publishing/download-requests/memory-repository'

// The résumé download-request routes (#219), Zod-first over the use cases
// (#243) and an in-memory store, with a clock the tests move. Statuses are
// the contract the website reads: 429 quota, 409 state, 410 expired.
const START = new Date('2026-12-12T20:00:00.000Z')
const HOUR = 60 * 60 * 1000
let now: Date
const clock = () => now

let store: DownloadRequestRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp({
        services: createServices({
            clock,
            downloadRequests: {
                list: (...a) => store.list(...a),
                get: (...a) => store.get(...a),
                countSince: (...a) => store.countSince(...a),
                create: (...a) => store.create(...a),
                update: (...a) => store.update(...a),
                recordDownload: (...a) => store.recordDownload(...a),
            },
        }),
    })
})

beforeEach(() => {
    now = START
    store = createMemoryDownloadRequestRepository(clock)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function as(claims: object, isAdmin: boolean) {
    ;(verifyAccessToken as any).mockResolvedValue(claims)
    ;(resolveAppRole as any).mockResolvedValue({
        role: isAdmin ? 'admin' : 'user',
        isAdmin,
    })
}

const reader = { sub: 'u1', email: 'u1@example.test' }
const asUser = (claims: object = reader) => as(claims, false)
const asAdmin = () => as({ sub: 'admin', email: 'a@example.test' }, true)
const bearer = (req: request.Test) => req.set('Authorization', 'Bearer t')

const base = '/api/resumeDownloadRequests'

async function create(body: object = {}) {
    asUser()
    return bearer(request(app).post(base)).send(body)
}

async function approved() {
    const { body } = await create()
    asAdmin()
    await bearer(request(app).patch(`${base}/${body.id}/approve`)).send({})
    return body.id as string
}

const record = (id: string) =>
    request(app)
        .post(`${base}/${id}/record-download`)
        .set('X-Mcp-Api-Key', gatewayKey.value)

describe('POST /api/resumeDownloadRequests (#139)', () => {
    it('creates a request for the caller from the JWT, never the body', async () => {
        const res = await create({ reason: 'hiring' })
        expect(res.status).toBe(201)
        expect(res.body).toMatchObject({
            userId: 'u1',
            userEmail: 'u1@example.test',
            reason: 'hiring',
            status: 'pending',
        })
        asUser()
        const spoof = await bearer(request(app).post(base)).send({
            userId: 'someone-else',
        })
        expect(spoof.status).toBe(400)
    })

    it('answers 429 for the fourth request in 30 days', async () => {
        for (let i = 0; i < 3; i++) expect((await create()).status).toBe(201)
        const res = await create()
        expect(res.status).toBe(429)
        expect(res.body.error).toMatch(/Quota exceeded/)
    })

    it('needs a token with a subject (401) and an email (400)', async () => {
        expect((await request(app).post(base).send({})).status).toBe(401)
        asUser({ email: 'u1@example.test' })
        expect((await bearer(request(app).post(base)).send({})).status).toBe(
            401,
        )
        asUser({ sub: 'u1' })
        expect((await bearer(request(app).post(base)).send({})).status).toBe(
            400,
        )
    })
})

describe('admin reads and decisions', () => {
    it('lists with filters, newest first, showing lazy expiry', async () => {
        const id = await approved()
        await create()
        now = new Date(START.getTime() + 73 * HOUR)
        asAdmin()
        const all = await bearer(request(app).get(base))
        expect(all.status).toBe(200)
        expect(all.body).toMatchObject({ total: 2, limit: 50, offset: 0 })
        asAdmin()
        const stored = await bearer(request(app).get(`${base}?status=approved`))
        expect(stored.body.requests).toEqual([
            expect.objectContaining({ id, status: 'expired' }),
        ])
    })

    it('reads, approves and denies by id; 404 and 409 as before', async () => {
        const { body: pending } = await create()
        asAdmin()
        const denied = await bearer(
            request(app).patch(`${base}/${pending.id}/deny`),
        ).send({ adminNote: 'no' })
        expect(denied.body).toMatchObject({ status: 'denied', adminNote: 'no' })
        asAdmin()
        const again = await bearer(
            request(app).patch(`${base}/${pending.id}/approve`),
        ).send({})
        expect(again.status).toBe(409)
        asAdmin()
        expect((await bearer(request(app).get(`${base}/nope`))).status).toBe(
            404,
        )
        asAdmin()
        expect(
            (await bearer(request(app).patch(`${base}/nope/approve`)).send({}))
                .status,
        ).toBe(404)
    })

    it('are admin-only', async () => {
        asUser()
        expect((await bearer(request(app).get(base))).status).toBe(403)
    })
})

describe('POST /{id}/record-download (#145)', () => {
    it('counts to the cap, fulfils, then answers 409', async () => {
        const id = await approved()
        expect((await record(id)).body.downloadCount).toBe(1)
        expect((await record(id)).body.downloadCount).toBe(2)
        expect((await record(id)).body).toMatchObject({
            downloadCount: 3,
            status: 'fulfilled',
        })
        const capped = await record(id)
        expect(capped.status).toBe(409)
        expect(capped.body.error).toBe('Download cap reached')
    })

    it('answers 410 once the window has closed, and 404 for an unknown id', async () => {
        const id = await approved()
        now = new Date(START.getTime() + 72 * HOUR)
        const expired = await record(id)
        expect(expired.status).toBe(410)
        expect(expired.body.error).toBe('Download window has expired')
        expect((await record('nope')).status).toBe(404)
    })

    it('needs the gateway key', async () => {
        expect(
            (await request(app).post(`${base}/x/record-download`)).status,
        ).toBe(401)
    })
})
