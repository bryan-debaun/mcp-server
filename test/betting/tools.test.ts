import { beforeEach, describe, expect, it } from 'vitest'
import { createMemoryBetRepository } from '../../src/betting/memory-repository'
import { registerBetTools } from '../../src/betting/tools'
import { createServices } from '../../src/composition'

// The bet tools (#128) over the bet use cases (#242), on an in-memory store:
// what they used to do against the database, plus settling once.
const NOW = new Date('2026-12-12T20:00:00.000Z')

type Handler = (args: any) => Promise<any>
let handlers: Map<string, Handler>

beforeEach(() => {
    handlers = new Map()
    const server: any = {
        registerTool: (name: string, _cfg: unknown, handler: Handler) =>
            handlers.set(name, handler),
    }
    registerBetTools(
        server,
        createServices({
            clock: () => NOW,
            bets: createMemoryBetRepository(() => NOW),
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

const celtics = {
    sport: 'NBA',
    event: 'Lakers @ Celtics',
    market: 'moneyline',
    selection: 'Celtics',
    oddsAmerican: 150,
    stake: 100,
    source: 'AI_ASSISTED',
    aiModel: 'claude',
}

describe('bet tools', () => {
    it('create-bet logs a pending bet at DraftKings by default', async () => {
        const { data } = await call('create-bet', celtics)
        expect(data).toMatchObject({
            id: 1,
            book: 'DraftKings',
            status: 'PENDING',
            source: 'AI_ASSISTED',
            aiModel: 'claude',
            placedAt: NOW.toISOString(),
            payout: null,
        })
    })

    it('create-bet refuses odds that are not American odds', async () => {
        const { isError, data } = await call('create-bet', {
            ...celtics,
            oddsAmerican: 50,
        })
        expect(isError).toBe(true)
        expect(data).toMatch(/Invalid oddsAmerican/)
    })

    it('settle-bet works out the payout on a win, then refuses a second settlement', async () => {
        const { data: bet } = await call('create-bet', celtics)
        const won = await call('settle-bet', { id: bet.id, status: 'WON' })
        expect(won.data).toMatchObject({
            status: 'WON',
            payout: 250,
            settledAt: NOW.toISOString(),
        })

        const again = await call('settle-bet', { id: bet.id, status: 'LOST' })
        expect(again.isError).toBe(true)
        expect(again.data).toMatch(/already settled \(WON\)/)

        const corrected = await call('settle-bet', {
            id: bet.id,
            status: 'LOST',
            correction: true,
        })
        expect(corrected.data).toMatchObject({ status: 'LOST', payout: 0 })
    })

    it('get-bet, update-bet, settle-bet and delete-bet report a missing bet', async () => {
        for (const [name, args] of [
            ['get-bet', { id: 9 }],
            ['update-bet', { id: 9, notes: 'x' }],
            ['settle-bet', { id: 9, status: 'LOST' }],
            ['delete-bet', { id: 9 }],
        ] as const) {
            const { isError, data } = await call(name, args)
            expect(isError, name).toBe(true)
            expect(data).toBe('Error: Bet not found')
        }
    })

    it('update-bet sets a closing line; delete-bet hands the bet back', async () => {
        const { data: bet } = await call('create-bet', celtics)
        const { data: updated } = await call('update-bet', {
            id: bet.id,
            closingOddsAmerican: 120,
        })
        expect(updated.closingOddsAmerican).toBe(120)
        const { data } = await call('delete-bet', { id: bet.id })
        expect(data).toMatchObject({
            message: 'Bet deleted successfully',
            bet: { id: bet.id },
        })
    })

    it('list-bets filters and pages, newest first', async () => {
        await call('create-bet', { ...celtics, sport: 'NFL' })
        await call('create-bet', {
            ...celtics,
            placedAt: '2026-12-13T00:00:00.000Z',
        })
        await call('create-bet', { ...celtics, source: 'INTUITION' })
        const { data } = await call('list-bets', {
            sport: 'NBA',
            source: 'AI_ASSISTED',
        })
        expect(data).toMatchObject({ total: 1, limit: 100, offset: 0 })
        expect(data.bets.map((b: any) => b.id)).toEqual([2])
        const all = await call('list-bets', { limit: 2 })
        expect(all.data.bets.map((b: any) => b.id)).toEqual([2, 3])
    })

    it('bet-analytics splits the scoreboard by source', async () => {
        const settled = async (fields: object, status: string) => {
            const { data } = await call('create-bet', { ...celtics, ...fields })
            await call('settle-bet', { id: data.id, status })
        }
        await settled({ source: 'INTUITION', oddsAmerican: 100 }, 'WON')
        await settled({ source: 'INTUITION', oddsAmerican: -110 }, 'LOST')
        await settled({ source: 'AI_ASSISTED' }, 'WON')
        const { data } = await call('bet-analytics', {})
        expect(data.overall.count).toBe(3)
        expect(data.bySource.INTUITION).toMatchObject({ count: 2, wins: 1 })
        expect(data.bySource.AI_ASSISTED.count).toBe(1)
        expect(data.bySource.AI_ASSISTED.profit).toBeCloseTo(150)

        const none = await call('bet-analytics', {
            from: '2027-01-01T00:00:00.000Z',
        })
        expect(none.data.overall.count).toBe(0)
    })
})
