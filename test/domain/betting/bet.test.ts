import { describe, expect, it } from 'vitest'
import { draftBet, reviseBet } from '../../../src/domain/betting/bet'
import { americanOdds, stake } from '../../../src/domain/betting/odds'
import { ValidationError } from '../../../src/domain/errors'

// The Bet aggregate's rules (#242): odds, stake, required details, legs.
const NOW = new Date('2026-12-12T20:00:00.000Z')

const minimal = {
    sport: 'NBA',
    event: 'Lakers @ Celtics',
    market: 'moneyline',
    selection: 'Celtics',
    oddsAmerican: -110,
    stake: 50,
    source: 'INTUITION',
}

describe('American odds and stake', () => {
    it('takes whole odds of +100 or more, or -100 or less', () => {
        for (const odds of [100, -100, 150, -110, 2500]) {
            expect(americanOdds(odds)).toBe(odds)
        }
        for (const odds of [0, 50, -99, 110.5]) {
            expect(() => americanOdds(odds)).toThrow(ValidationError)
        }
    })

    it('names the field in the error', () => {
        expect(() => americanOdds(5, 'closingOddsAmerican')).toThrow(
            /^Invalid closingOddsAmerican:/,
        )
    })

    it('takes a stake above zero', () => {
        expect(stake(0.5)).toBe(0.5)
        for (const value of [0, -5, Number.NaN]) {
            expect(() => stake(value)).toThrow(/^Invalid stake:/)
        }
    })
})

describe('draftBet', () => {
    it('defaults the book, the placement time and the rest', () => {
        expect(draftBet(minimal, NOW)).toEqual({
            ...minimal,
            league: null,
            line: null,
            book: 'DraftKings',
            aiModel: null,
            aiRationale: null,
            aiEstProb: null,
            aiEV: null,
            closingLine: null,
            closingOddsAmerican: null,
            legs: null,
            notes: null,
            placedAt: NOW,
        })
    })

    it('keeps what is given', () => {
        const placedAt = new Date('2026-12-01T00:00:00.000Z')
        const draft = draftBet(
            { ...minimal, book: 'FanDuel', placedAt, aiEstProb: 0.55 },
            NOW,
        )
        expect(draft).toMatchObject({
            book: 'FanDuel',
            placedAt,
            aiEstProb: 0.55,
        })
    })

    it('requires the sport, event, selection, market, source, odds and stake', () => {
        for (const field of Object.keys(minimal)) {
            const { [field]: _gone, ...rest } = minimal as any
            expect(() => draftBet(rest, NOW), field).toThrow(
                new RegExp(`^Invalid ${field}: required`),
            )
        }
        expect(() => draftBet({ ...minimal, sport: '  ' }, NOW)).toThrow(
            /^Invalid sport/,
        )
    })

    it('checks odds, stake and the AI probability', () => {
        expect(() => draftBet({ ...minimal, oddsAmerican: 40 }, NOW)).toThrow(
            /^Invalid oddsAmerican/,
        )
        expect(() => draftBet({ ...minimal, stake: 0 }, NOW)).toThrow(
            /^Invalid stake/,
        )
        expect(() => draftBet({ ...minimal, aiEstProb: 1.2 }, NOW)).toThrow(
            /^Invalid aiEstProb/,
        )
    })

    it('takes parlay legs with or without their own odds (#137)', () => {
        const draft = draftBet(
            {
                ...minimal,
                market: 'parlay',
                legs: [
                    { event: 'A @ B', selection: 'A', oddsAmerican: -150 },
                    { event: 'A @ B', selection: 'Over 220.5', line: 220.5 },
                ],
            },
            NOW,
        )
        expect(draft.legs).toEqual([
            { event: 'A @ B', selection: 'A', oddsAmerican: -150 },
            { event: 'A @ B', selection: 'Over 220.5', line: 220.5 },
        ])
        expect(() =>
            draftBet(
                {
                    ...minimal,
                    legs: [{ event: 'A', selection: 'B', oddsAmerican: 3 }],
                },
                NOW,
            ),
        ).toThrow(/^Invalid legs\[0\]\.oddsAmerican/)
    })
})

describe('reviseBet', () => {
    it('keeps only the fields given, checked', () => {
        expect(
            reviseBet({ closingOddsAmerican: -120, notes: 'steam' }),
        ).toEqual({ closingOddsAmerican: -120, notes: 'steam' })
        expect(() => reviseBet({ closingOddsAmerican: 12 })).toThrow(
            ValidationError,
        )
        expect(reviseBet({})).toEqual({})
    })
})
