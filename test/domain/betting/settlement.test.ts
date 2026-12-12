import { describe, expect, it } from 'vitest'
import type { BetStatus } from '../../../src/domain/betting/bet'
import {
    type AmericanOdds,
    americanOdds,
    stake,
} from '../../../src/domain/betting/odds'
import { settle } from '../../../src/domain/betting/settlement'
import { ValidationError } from '../../../src/domain/errors'

// Settling a bet (#242): the payout rules, and settling once.
const NOW = new Date('2026-12-12T20:00:00.000Z')

const bet = (status: BetStatus = 'PENDING', odds = 150) => ({
    id: 7,
    status,
    stake: stake(100),
    oddsAmerican: americanOdds(odds) as AmericanOdds,
})

describe('settle', () => {
    it('pays stake × decimal odds on a win', () => {
        expect(settle(bet('PENDING', 150), { status: 'WON' }, NOW)).toEqual({
            status: 'WON',
            payout: 250,
            settledAt: NOW,
        })
        expect(
            settle(bet('PENDING', -200), { status: 'WON' }, NOW).payout,
        ).toBeCloseTo(150)
    })

    it('returns the stake on a push or a void, and nothing on a loss', () => {
        expect(settle(bet(), { status: 'PUSH' }, NOW).payout).toBe(100)
        expect(settle(bet(), { status: 'VOID' }, NOW).payout).toBe(100)
        expect(settle(bet(), { status: 'LOST' }, NOW).payout).toBe(0)
    })

    it('takes a payout given, on any result', () => {
        expect(settle(bet(), { status: 'WON', payout: 240 }, NOW).payout).toBe(
            240,
        )
        expect(settle(bet(), { status: 'LOST', payout: 10 }, NOW).payout).toBe(
            10,
        )
    })

    it('refuses a negative or non-finite payout', () => {
        for (const payout of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(() => settle(bet(), { status: 'WON', payout }, NOW)).toThrow(
                ValidationError,
            )
        }
    })

    it('refuses to settle a settled bet again', () => {
        for (const status of ['WON', 'LOST', 'PUSH', 'VOID'] as const) {
            expect(() => settle(bet(status), { status: 'LOST' }, NOW)).toThrow(
                /Invalid settlement: bet 7 is already settled/,
            )
        }
    })

    it('changes a settled result when asked for a correction', () => {
        expect(
            settle(bet('WON'), { status: 'LOST' }, NOW, { correction: true }),
        ).toEqual({ status: 'LOST', payout: 0, settledAt: NOW })
    })
})
