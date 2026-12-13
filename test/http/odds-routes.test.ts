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

// The Odds API itself is the stand-in; its error classes stay real, since
// the routes translate them.
const upstream = vi.hoisted(() => ({
    getSports: vi.fn(),
    getEvents: vi.fn(),
    getOdds: vi.fn(),
    getEventOdds: vi.fn(),
    getScores: vi.fn(),
}))
vi.mock('../../src/adapters/odds/the-odds-api', async (original) => ({
    ...(await original<object>()),
    ...upstream,
}))

vi.mock('../../src/composition', async (original) =>
    (await import('../support/in-memory-composition')).withInMemoryRepositories(
        original,
    ),
)

import {
    OddsApiNotConfiguredError,
    OddsApiRequestError,
} from '../../src/adapters/odds/the-odds-api'
import { createHttpApp } from '../../src/http/server'

// The odds routes (#259): the MCP odds tools' analysis, over REST, behind the
// gateway key.
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp()
})

beforeEach(() => {
    vi.clearAllMocks()
})

const get = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const post = (path: string, body: object) =>
    request(app).post(path).set('X-Mcp-Api-Key', gatewayKey.value).send(body)

/** One game, two books, h2h: Book B pays +130 on a fair ~50% away side. */
const game = {
    id: 'evt1',
    sport_key: 'basketball_nba',
    commence_time: '2026-12-14T00:00:00Z',
    home_team: 'Celtics',
    away_team: 'Knicks',
    bookmakers: [
        {
            key: 'a',
            title: 'Book A',
            last_update: '2026-12-13T00:00:00Z',
            markets: [
                {
                    key: 'h2h',
                    outcomes: [
                        { name: 'Celtics', price: -110 },
                        { name: 'Knicks', price: -110 },
                    ],
                },
            ],
        },
        {
            key: 'b',
            title: 'Book B',
            last_update: '2026-12-13T00:00:00Z',
            markets: [
                {
                    key: 'h2h',
                    outcomes: [
                        { name: 'Celtics', price: -150 },
                        { name: 'Knicks', price: 130 },
                    ],
                },
            ],
        },
    ],
}

describe('odds routes (#259)', () => {
    describe('the gateway key', () => {
        it.each([
            ['get', '/api/odds/sports'],
            ['get', '/api/odds/sports/basketball_nba/positive-ev'],
            ['post', '/api/odds/devig'],
        ] as const)('%s %s needs it', async (method, path) => {
            const res = await request(app)[method](path).send({})
            expect(res.status).toBe(401)
            expect(upstream.getSports).not.toHaveBeenCalled()
            expect(upstream.getOdds).not.toHaveBeenCalled()
        })

        it('is accepted as a bearer token too', async () => {
            upstream.getSports.mockResolvedValue([])
            const res = await request(app)
                .get('/api/odds/sports')
                .set('Authorization', `Bearer ${gatewayKey.value}`)
            expect(res.status).toBe(200)
        })
    })

    it('is read-only: no odds route takes PUT, PATCH or DELETE', async () => {
        for (const method of ['put', 'patch', 'delete'] as const) {
            const res = await request(app)
                [method]('/api/odds/sports/basketball_nba/odds')
                .set('X-Mcp-Api-Key', gatewayKey.value)
            expect(res.status).toBe(404)
        }
    })

    it('GET /api/odds/sports lists sports', async () => {
        const sport = {
            key: 'basketball_nba',
            group: 'Basketball',
            title: 'NBA',
            description: 'US Basketball',
            active: true,
            has_outcomes: false,
        }
        upstream.getSports.mockResolvedValue([sport])
        const res = await get('/api/odds/sports')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ count: 1, sports: [sport] })
    })

    it('GET .../events lists events for the sport', async () => {
        upstream.getEvents.mockResolvedValue([])
        const res = await get('/api/odds/sports/basketball_nba/events')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ count: 0, events: [] })
        expect(upstream.getEvents).toHaveBeenCalledWith('basketball_nba')
    })

    it('GET .../odds shapes each event and passes the scope on', async () => {
        upstream.getOdds.mockResolvedValue([game])
        const res = await get(
            '/api/odds/sports/basketball_nba/odds?markets=h2h,spreads&regions=us',
        )
        expect(res.status).toBe(200)
        expect(res.body.count).toBe(1)
        expect(res.body.events[0]).toMatchObject({
            eventId: 'evt1',
            matchup: 'Knicks @ Celtics',
            books: [{ book: 'Book A' }, { book: 'Book B' }],
        })
        expect(upstream.getOdds).toHaveBeenCalledWith('basketball_nba', {
            markets: 'h2h,spreads',
            regions: 'us',
        })
    })

    it('GET .../events/{eventId}/odds shapes one event', async () => {
        upstream.getEventOdds.mockResolvedValue(game)
        const res = await get(
            '/api/odds/sports/basketball_nba/events/evt1/odds',
        )
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ eventId: 'evt1' })
        expect(upstream.getEventOdds).toHaveBeenCalledWith(
            'basketball_nba',
            'evt1',
            {},
        )
    })

    it('GET .../scores reads daysFrom as a number', async () => {
        upstream.getScores.mockResolvedValue([])
        const res = await get(
            '/api/odds/sports/basketball_nba/scores?daysFrom=2',
        )
        expect(res.status).toBe(200)
        expect(upstream.getScores).toHaveBeenCalledWith('basketball_nba', 2)
    })

    it('GET .../scores rejects daysFrom outside 1-3', async () => {
        const res = await get(
            '/api/odds/sports/basketball_nba/scores?daysFrom=9',
        )
        expect(res.status).toBe(400)
        expect(upstream.getScores).not.toHaveBeenCalled()
    })

    it('GET .../positive-ev finds the price beating the consensus', async () => {
        upstream.getOdds.mockResolvedValue([game])
        const res = await get(
            '/api/odds/sports/basketball_nba/positive-ev?threshold=0.01',
        )
        expect(res.status).toBe(200)
        expect(res.body.threshold).toBe(0.01)
        expect(res.body.opportunities[0]).toMatchObject({
            outcome: 'Knicks',
            book: 'Book B',
            price: 130,
        })
        expect(res.body.opportunities[0].ev).toBeGreaterThan(0.01)
    })

    it('GET .../arbitrage answers with a count and a note', async () => {
        upstream.getOdds.mockResolvedValue([game])
        const res = await get('/api/odds/sports/basketball_nba/arbitrage')
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ count: expect.any(Number) })
        expect(Array.isArray(res.body.arbitrage)).toBe(true)
    })

    it('POST /api/odds/devig strips the vig without calling upstream', async () => {
        const res = await post('/api/odds/devig', {
            oddsAmerican: [-110, -110],
        })
        expect(res.status).toBe(200)
        expect(res.body.fairProbs).toEqual([0.5, 0.5])
        expect(res.body.holdPct).toBeGreaterThan(0)
    })

    it('POST /api/odds/parlay combines the legs', async () => {
        const res = await post('/api/odds/parlay', {
            legs: [{ oddsAmerican: 100 }, { oddsAmerican: 100 }],
        })
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ legCount: 2, combinedDecimal: 4 })
    })

    describe('bad input is a 400', () => {
        it.each([
            [
                'a sport key outside [a-z0-9_]',
                '/api/odds/sports/NBA;drop/events',
            ],
            [
                'a markets list with a stray parameter',
                '/api/odds/sports/basketball_nba/odds?markets=h2h%26apiKey=x',
            ],
        ])('%s', async (_label, path) => {
            const res = await get(path)
            expect(res.status).toBe(400)
            expect(upstream.getEvents).not.toHaveBeenCalled()
            expect(upstream.getOdds).not.toHaveBeenCalled()
        })

        it.each([
            ['a price between -100 and +100', { oddsAmerican: [-110, 50] }],
            ['a single price', { oddsAmerican: [-110] }],
            ['an unknown field', { oddsAmerican: [-110, -110], extra: 1 }],
        ])('devig: %s', async (_label, body) => {
            const res = await post('/api/odds/devig', body)
            expect(res.status).toBe(400)
        })

        it('parlay: a fair probability above 1', async () => {
            const res = await post('/api/odds/parlay', {
                legs: [
                    { oddsAmerican: 100, fairProb: 1.5 },
                    { oddsAmerican: 100 },
                ],
            })
            expect(res.status).toBe(400)
        })
    })

    describe('upstream failures', () => {
        it('not configured is a 503', async () => {
            upstream.getSports.mockRejectedValue(
                new OddsApiNotConfiguredError(),
            )
            const res = await get('/api/odds/sports')
            expect(res.status).toBe(503)
        })

        it('an unknown sport is a 404', async () => {
            upstream.getEvents.mockRejectedValue(
                new OddsApiRequestError(404, 'Unknown sport'),
            )
            const res = await get('/api/odds/sports/curling_xyz/events')
            expect(res.status).toBe(404)
        })

        it('a rejected parameter is a 400', async () => {
            upstream.getOdds.mockRejectedValue(
                new OddsApiRequestError(422, 'Invalid markets'),
            )
            const res = await get(
                '/api/odds/sports/basketball_nba/odds?markets=nonsense',
            )
            expect(res.status).toBe(400)
        })

        it('any other upstream status is a 502 that does not echo the body', async () => {
            upstream.getSports.mockRejectedValue(
                new OddsApiRequestError(401, 'secret upstream detail'),
            )
            const res = await get('/api/odds/sports')
            expect(res.status).toBe(502)
            expect(JSON.stringify(res.body)).not.toContain('secret')
        })

        it('no answer at all is a 502', async () => {
            upstream.getSports.mockRejectedValue(new TypeError('fetch failed'))
            const res = await get('/api/odds/sports')
            expect(res.status).toBe(502)
        })
    })
})
