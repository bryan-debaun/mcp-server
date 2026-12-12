// The Bet aggregate (#242, ADR 0011). A bet is logged PENDING with its
// details, may be edited (a closing line for CLV, a typo), and is settled
// once (`settlement.ts`). Its legs, on a parlay, are value objects with no
// identity of their own.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import { ValidationError } from '../../domain/errors'
import { type AmericanOdds, americanOdds, type Stake, stake } from './odds'

export const BET_MARKETS = [
    'moneyline',
    'spread',
    'total',
    'prop',
    'parlay',
] as const
export type BetMarket = (typeof BET_MARKETS)[number]

export const BET_SOURCES = ['INTUITION', 'AI_ASSISTED'] as const
export type BetSource = (typeof BET_SOURCES)[number]

/** The outcomes a bet can be settled with. */
export const SETTLED_STATUSES = ['WON', 'LOST', 'PUSH', 'VOID'] as const
export type SettledStatus = (typeof SETTLED_STATUSES)[number]

export const BET_STATUSES = ['PENDING', ...SETTLED_STATUSES] as const
export type BetStatus = (typeof BET_STATUSES)[number]

export const DEFAULT_BOOK = 'DraftKings'

export interface BetLeg {
    event: string
    selection: string
    /** Absent on same-game parlays, which only price the whole (#137). */
    oddsAmerican?: AmericanOdds
    line?: number
}

/** What was bet: everything an edit may change. */
export interface BetDetails {
    sport: string
    league: string | null
    event: string
    market: BetMarket
    selection: string
    line: number | null
    oddsAmerican: AmericanOdds
    stake: Stake
    book: string
    source: BetSource
    aiModel: string | null
    aiRationale: string | null
    /** The AI's estimated win probability, 0..1. */
    aiEstProb: number | null
    aiEV: number | null
    closingLine: number | null
    closingOddsAmerican: AmericanOdds | null
    /** Parlay legs. Stored rows may predate any rule, so reads don't check them. */
    legs: readonly BetLeg[] | null
    notes: string | null
}

/** How a bet came out. A pending bet has no payout and no `settledAt`. */
export interface Settlement {
    status: BetStatus
    /** Total returned, stake included: 0 on a loss. */
    payout: number | null
    settledAt: Date | null
}

export interface Bet extends BetDetails, Settlement {
    id: number
    placedAt: Date
    createdAt: Date
    updatedAt: Date
}

/** A bet about to be logged: always pending. */
export interface BetDraft extends BetDetails {
    placedAt: Date
}

/** An edit; only the fields present change. */
export type BetChanges = Partial<BetDetails>

/** What a repository writes on an update: an edit or a settlement. */
export type BetPatch = BetChanges & Partial<Settlement>

/** Loose input, e.g. a tool's arguments. Schemas have checked the types. */
type Fields = Record<string, unknown>

const REQUIRED_TEXT = ['sport', 'event', 'selection'] as const

function requireText(field: string, value: unknown): string {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new ValidationError(`Invalid ${field}: required`)
    }
    return value
}

function legsOf(value: unknown): BetLeg[] {
    return (value as Fields[]).map((leg, i) => ({
        event: requireText(`legs[${i}].event`, leg.event),
        selection: requireText(`legs[${i}].selection`, leg.selection),
        ...(leg.oddsAmerican !== undefined && {
            oddsAmerican: americanOdds(
                leg.oddsAmerican as number,
                `legs[${i}].oddsAmerican`,
            ),
        }),
        ...(leg.line !== undefined && { line: leg.line as number }),
    }))
}

function probability(field: string, value: unknown): number {
    const n = value as number
    if (!(n >= 0 && n <= 1)) {
        throw new ValidationError(`Invalid ${field}: must be between 0 and 1`)
    }
    return n
}

/** The details present in `fields`, each checked against its rule. */
function detailsOf(fields: Fields): BetChanges {
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue
        switch (key) {
            case 'sport':
            case 'event':
            case 'selection':
                out[key] = requireText(key, value)
                break
            case 'oddsAmerican':
            case 'closingOddsAmerican':
                out[key] = americanOdds(value as number, key)
                break
            case 'stake':
                out[key] = stake(value as number)
                break
            case 'aiEstProb':
                out[key] = probability(key, value)
                break
            case 'legs':
                out[key] = legsOf(value)
                break
            case 'league':
            case 'market':
            case 'line':
            case 'book':
            case 'source':
            case 'aiModel':
            case 'aiRationale':
            case 'aiEV':
            case 'closingLine':
            case 'notes':
                out[key] = value
                break
            // Anything else isn't a detail of a bet; schemas keep it out.
        }
    }
    return out as BetChanges
}

/**
 * A new bet from loose input. `placedAt` defaults to `now`, the book to
 * DraftKings; what isn't given is null.
 */
export function draftBet(fields: Fields, now: Date): BetDraft {
    for (const field of REQUIRED_TEXT) requireText(field, fields[field])
    for (const field of ['market', 'source', 'oddsAmerican', 'stake']) {
        if (fields[field] === undefined) {
            throw new ValidationError(`Invalid ${field}: required`)
        }
    }
    // Every required detail is present: checked just above.
    const details = detailsOf(fields) as Partial<BetDetails>
    return {
        league: null,
        line: null,
        book: DEFAULT_BOOK,
        aiModel: null,
        aiRationale: null,
        aiEstProb: null,
        aiEV: null,
        closingLine: null,
        closingOddsAmerican: null,
        legs: null,
        notes: null,
        ...details,
        placedAt: (fields.placedAt as Date | undefined) ?? now,
    } as BetDraft
}

/** An edit from loose input, checked; only the fields present. */
export function reviseBet(fields: Fields): BetChanges {
    return detailsOf(fields)
}
