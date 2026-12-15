// Each odds tool, called the way an MCP client calls it (#293): the SDK checks
// every result against the tool's output schema, the same shape as its REST
// route's response, and the harness fails the test on any mismatch.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The Odds API, stubbed at the adapter as the other odds tests do.
vi.mock('../../../src/adapters/odds/the-odds-api', () => ({
    getSports: vi.fn(),
    getEvents: vi.fn(),
    getOdds: vi.fn(),
    getEventOdds: vi.fn(),
    getScores: vi.fn(),
    isOddsConfigured: vi.fn(() => true),
}))

import * as adapter from '../../../src/adapters/odds/the-odds-api'
import { registerOddsTools } from '../../../src/tools/odds'
import { type CallTool, connectTools } from '../../support/tool-harness'

const api = adapter as unknown as Record<
    'getSports' | 'getEvents' | 'getOdds' | 'getEventOdds' | 'getScores',
    ReturnType<typeof vi.fn>
>

const event = {
    id: 'e1',
    sport_key: 'basketball_nba',
    sport_title: 'NBA',
    commence_time: '2026-06-29T00:00:00Z',
    home_team: 'Home',
    away_team: 'Away',
}

const book = (title: string, home: number, away: number, point?: number) => ({
    key: title.toLowerCase(),
    title,
    markets: [
        {
            key: point === undefined ? 'h2h' : 'spreads',
            outcomes: [
                { name: 'Home', price: home, point },
                { name: 'Away', price: away, point: point && -point },
            ],
        },
    ],
})

// BookB's Home price beats the consensus, and the two books together are an
// arb, so both scans have something to report.
const game = {
    ...event,
    bookmakers: [book('BookA', 110, -130), book('BookB', -130, 110)],
}

let call: CallTool

beforeAll(async () => {
    call = await connectTools(registerOddsTools)
})

beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset()
})

describe('odds tool results match their output schemas (#293)', () => {
    it('list-sports', async () => {
        api.getSports.mockResolvedValueOnce([
            {
                key: 'basketball_nba',
                group: 'Basketball',
                title: 'NBA',
                description: 'US Basketball',
                active: true,
                has_outcomes: false,
            },
        ])
        const { isError, structured } = await call('list-sports')
        expect(isError).toBe(false)
        expect(structured).toMatchObject({ count: 1 })
    })

    it('list-events, including a matchup without teams yet', async () => {
        api.getEvents.mockResolvedValueOnce([
            event,
            { ...event, id: 'e2', home_team: null, away_team: null },
        ])
        const { structured } = await call('list-events', {
            sport: 'basketball_nba',
        })
        expect(structured).toMatchObject({ count: 2 })
    })

    it('get-odds for a whole sport', async () => {
        api.getOdds.mockResolvedValueOnce([game])
        const { structured } = await call('get-odds', {
            sport: 'basketball_nba',
        })
        expect(structured).toMatchObject({
            count: 1,
            events: [{ eventId: 'e1', matchup: 'Away @ Home' }],
        })
    })

    it('get-odds for one event: the same shape, a list of one', async () => {
        api.getEventOdds.mockResolvedValueOnce({
            ...game,
            bookmakers: [book('BookA', -110, -110, 3.5)],
        })
        const { structured } = await call('get-odds', {
            sport: 'basketball_nba',
            eventId: 'e1',
        })
        expect(structured).toMatchObject({
            count: 1,
            events: [
                {
                    eventId: 'e1',
                    books: [
                        {
                            markets: [
                                {
                                    market: 'spreads',
                                    outcomes: [{ point: 3.5 }, { point: -3.5 }],
                                },
                            ],
                        },
                    ],
                },
            ],
        })
        expect(api.getEventOdds).toHaveBeenCalledWith(
            'basketball_nba',
            'e1',
            expect.anything(),
        )
    })

    it('get-scores, finished and not yet started', async () => {
        api.getScores.mockResolvedValueOnce([
            {
                ...event,
                completed: true,
                scores: [
                    { name: 'Home', score: '110' },
                    { name: 'Away', score: '104' },
                ],
                last_update: '2026-06-29T03:00:00Z',
            },
            {
                ...event,
                id: 'e2',
                completed: false,
                scores: null,
                last_update: null,
            },
        ])
        const { structured } = await call('get-scores', {
            sport: 'basketball_nba',
            daysFrom: 1,
        })
        expect(structured).toMatchObject({ count: 2 })
    })

    it('find-positive-ev', async () => {
        api.getOdds.mockResolvedValueOnce([game])
        const { structured } = await call('find-positive-ev', {
            sport: 'basketball_nba',
        })
        expect((structured as { count: number }).count).toBeGreaterThan(0)
    })

    it('find-arbitrage', async () => {
        api.getOdds.mockResolvedValueOnce([game])
        const { structured } = await call('find-arbitrage', {
            sport: 'basketball_nba',
        })
        expect(structured).toMatchObject({
            count: 1,
            arbitrage: [{ isArb: true }],
        })
    })

    it('devig', async () => {
        const { structured } = await call('devig', {
            oddsAmerican: [-110, -110],
        })
        expect(structured).toMatchObject({ holdPct: expect.any(Number) })
    })

    it('build-parlay, with and without fair probabilities', async () => {
        const plain = await call('build-parlay', {
            legs: [{ oddsAmerican: -110 }, { oddsAmerican: 150 }],
        })
        expect(plain.structured).toMatchObject({ legCount: 2, ev: null })

        const priced = await call('build-parlay', {
            legs: [
                { oddsAmerican: -110, fairProb: 0.55 },
                { oddsAmerican: 150, fairProb: 0.42 },
            ],
        })
        expect(priced.structured).toMatchObject({
            legCount: 2,
            ev: expect.any(Number),
        })
    })

    it('drops a field The Odds API adds, rather than failing the call', async () => {
        api.getSports.mockResolvedValueOnce([
            {
                key: 'basketball_nba',
                group: 'Basketball',
                title: 'NBA',
                description: 'US Basketball',
                active: true,
                has_outcomes: false,
                someNewField: 'x',
            },
        ])
        const { isError, structured } = await call('list-sports')
        expect(isError).toBe(false)
        const [sport] = (structured as { sports: object[] }).sports
        expect(sport).toMatchObject({ key: 'basketball_nba' })
        expect(sport).not.toHaveProperty('someNewField')
    })

    it('an API failure is an error result with a code, not a schema failure', async () => {
        api.getSports.mockRejectedValueOnce(
            new Error('Odds API not configured: set ODDS_API_KEY'),
        )
        const { isError, data, code } = await call('list-sports')
        expect(isError).toBe(true)
        expect(data).toMatch(/not configured/i)
        expect(code).toBe('INTERNAL')
    })
})
