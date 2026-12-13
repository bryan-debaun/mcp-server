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
import type { ResumeRepository } from '../../src/domain/publishing/resume-repository'
import { createHttpApp } from '../../src/http/server'
import { createMemoryResumeRepository } from '../../src/publishing/resume/memory-repository'

// The résumé routes (#219), Zod-first over the résumé use cases (#243) and
// an in-memory store: the contract the TSOA controller published. The one
// rule that matters most: the public read never carries private contact.
const NOW = new Date('2026-12-12T20:00:00.000Z')
const clock = () => NOW

let store: ResumeRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp({
        services: createServices({
            clock,
            resume: {
                get: () => store.get(),
                replace: (document) => store.replace(document),
            },
        }),
    })
})

beforeEach(() => {
    store = createMemoryResumeRepository(clock)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

const withKey = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const put = (body: object) => {
    asAdmin()
    return request(app)
        .put('/api/resume')
        .set('Authorization', 'Bearer t')
        .send(body)
}

const resume = {
    basics: {
        name: 'Bryan',
        label: 'Engineer',
        privateContact: { email: 'x@example.test', phone: '555' },
        extra: 'kept',
    },
    work: [{ name: 'Acme', highlights: ['a'] }],
    meta: { theme: 'even' },
}
const { privateContact: _p, ...publicBasics } = resume.basics

describe('Résumé routes (#147, #219, #243)', () => {
    it('GET answers 404 before a résumé is stored', async () => {
        const res = await withKey('/api/resume')
        expect(res.status).toBe(404)
        expect(res.body.error).toBe('Résumé not found')
        expect((await withKey('/api/resume/full')).status).toBe(404)
    })

    it('PUT replaces the document, keeping unknown fields', async () => {
        const res = await put(resume)
        expect(res.status).toBe(200)
        expect(res.body).toEqual({
            document: resume,
            updatedAt: NOW.toISOString(),
        })
    })

    it('public GET never carries private contact', async () => {
        await put(resume)
        const res = await withKey('/api/resume')
        expect(res.status).toBe(200)
        expect(res.body.document).toEqual({ ...resume, basics: publicBasics })
        expect(JSON.stringify(res.body)).not.toMatch(/x@example\.test|555/)
    })

    it('GET /full returns private contact to the gateway key', async () => {
        await put(resume)
        const res = await withKey('/api/resume/full')
        expect(res.status).toBe(200)
        expect(res.body.document).toEqual(resume)
    })

    it('GET /full also admits an admin JWT without the key', async () => {
        await put(resume)
        asAdmin()
        const res = await request(app)
            .get('/api/resume/full')
            .set('Authorization', 'Bearer t')
        expect(res.status).toBe(200)
        expect(res.body.document.basics.privateContact).toEqual(
            resume.basics.privateContact,
        )
    })

    it('GET /full refuses a caller with neither', async () => {
        expect((await request(app).get('/api/resume/full')).status).toBe(401)
        expect((await request(app).get('/api/resume')).status).toBe(401)
    })

    it('PUT refuses a non-admin and a document without basics.name', async () => {
        expect(
            (await request(app).put('/api/resume').send(resume)).status,
        ).toBe(401)
        expect((await put({ basics: {} })).status).toBe(400)
        expect((await put({ basics: { name: 'B' }, work: 'x' })).status).toBe(
            400,
        )
    })
})
