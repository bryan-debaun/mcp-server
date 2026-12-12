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
import { createMemoryBetRepository } from '../../src/betting/memory-repository'
import { createServices } from '../../src/composition'
import type { BetRepository } from '../../src/domain/betting/repository'
import { createHttpApp } from '../../src/http/server'

// The bet routes (#219), Zod-first over the bet use cases (#242) and an
// in-memory store: the contract the TSOA controller published, plus
// settling once.
const NOW = new Date('2026-12-12T20:00:00.000Z')
const clock = () => NOW

let bets: BetRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp({
        services: createServices({
            clock,
            bets: {
                list: (...a) => bets.list(...a),
                get: (...a) => bets.get(...a),
                create: (...a) => bets.create(...a),
                update: (...a) => bets.update(...a),
                delete: (...a) => bets.delete(...a),
            },
        }),
    })
})

beforeEach(() => {
    bets = createMemoryBetRepository(clock)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const write = (method: 'post' | 'put' | 'delete', path: string) => {
    asAdmin()
    return request(app)[method](path).set('Authorization', 'Bearer t')
}

const celtics = {
    sport: 'NBA',
    event: 'Lakers @ Celtics',
    market: 'moneyline',
    selection: 'Celtics',
    oddsAmerican: 150,
    stake: 100,
    source: 'INTUITION',
}

async function create(body: object = celtics) {
    const res = await write('post', '/api/bets').send(body)
    expect(res.status).toBe(201)
    return res.body
}

describe('Bet routes (#219, #242)', () => {
    it('POST /api/bets logs a bet; GET reads it back', async () => {
        const bet = await create()
        expect(bet).toMatchObject({
            id: 1,
            ...celtics,
            book: 'DraftKings',
            status: 'PENDING',
            placedAt: NOW.toISOString(),
            settledAt: null,
            payout: null,
            legs: null,
            createdAt: NOW.toISOString(),
        })
        const got = await read(`/api/bets/${bet.id}`)
        expect(got.status).toBe(200)
        expect(got.body).toEqual(bet)
    })

    it('POST /api/bets refuses a missing field, an unknown one, or bad odds', async () => {
        const { stake: _s, ...noStake } = celtics
        expect((await write('post', '/api/bets').send(noStake)).status).toBe(
            400,
        )
        expect(
            (await write('post', '/api/bets').send({ ...celtics, extra: 1 }))
                .status,
        ).toBe(400)
        const bad = await write('post', '/api/bets').send({
            ...celtics,
            oddsAmerican: -50,
        })
        expect(bad.status).toBe(400)
        expect(bad.body.error).toMatch(/Invalid oddsAmerican/)
    })

    it('writes need an admin; reads need the gateway key', async () => {
        expect(
            (await request(app).post('/api/bets').send(celtics)).status,
        ).toBe(401)
        expect((await request(app).get('/api/bets')).status).toBe(401)
    })

    it('GET /api/bets lists with filters, newest first', async () => {
        await create({ ...celtics, placedAt: '2026-12-01T00:00:00.000Z' })
        await create({ ...celtics, source: 'AI_ASSISTED' })
        await create({ ...celtics, sport: 'NFL' })
        const res = await read('/api/bets?sport=NBA&limit=10')
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ total: 2, limit: 10, offset: 0 })
        expect(res.body.bets.map((b: any) => b.id)).toEqual([2, 1])
        expect(
            (await read('/api/bets?source=AI_ASSISTED')).body.bets.map(
                (b: any) => b.id,
            ),
        ).toEqual([2])
        expect((await read('/api/bets?market=nope')).status).toBe(400)
    })

    it('POST /api/bets/{id}/settle settles once; a correction changes the result', async () => {
        const { id } = await create()
        const won = await write('post', `/api/bets/${id}/settle`).send({
            status: 'WON',
        })
        expect(won.status).toBe(200)
        expect(won.body).toMatchObject({
            status: 'WON',
            payout: 250,
            settledAt: NOW.toISOString(),
        })

        const again = await write('post', `/api/bets/${id}/settle`).send({
            status: 'LOST',
        })
        expect(again.status).toBe(400)
        expect(again.body.error).toMatch(/already settled \(WON\)/)

        const corrected = await write('post', `/api/bets/${id}/settle`).send({
            status: 'LOST',
            correction: true,
        })
        expect(corrected.status).toBe(200)
        expect(corrected.body).toMatchObject({ status: 'LOST', payout: 0 })
    })

    it('PUT /api/bets/{id} edits; DELETE removes', async () => {
        const { id } = await create()
        const put = await write('put', `/api/bets/${id}`).send({
            closingOddsAmerican: 130,
        })
        expect(put.status).toBe(200)
        expect(put.body.closingOddsAmerican).toBe(130)
        const del = await write('delete', `/api/bets/${id}`)
        expect(del.status).toBe(200)
        expect(del.body).toEqual({ success: true })
        expect((await read(`/api/bets/${id}`)).status).toBe(404)
    })

    it('answers 404 for a missing bet', async () => {
        expect((await read('/api/bets/9')).status).toBe(404)
        expect((await write('put', '/api/bets/9').send({})).status).toBe(404)
        expect(
            (
                await write('post', '/api/bets/9/settle').send({
                    status: 'WON',
                })
            ).status,
        ).toBe(404)
        expect((await write('delete', '/api/bets/9')).status).toBe(404)
    })

    it('GET /api/bets/analytics is not taken for an id', async () => {
        const { id } = await create()
        await write('post', `/api/bets/${id}/settle`).send({ status: 'WON' })
        const res = await read('/api/bets/analytics?source=INTUITION')
        expect(res.status).toBe(200)
        expect(res.body.overall).toMatchObject({
            count: 1,
            wins: 1,
            profit: 150,
        })
        expect(res.body.bySource.AI_ASSISTED.count).toBe(0)
    })
})
