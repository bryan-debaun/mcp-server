// Settling a bet (#242). A bet is settled once. Changing the result of a
// settled bet is a correction, and the caller must say so: a second
// settlement is far more often a mistake (a double submit, the wrong bet)
// than a fix, and it rewrites the scoreboard either way.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import { ValidationError } from '../../domain/errors'
import type { Bet, SettledStatus, Settlement } from './bet'
import { americanToDecimal } from './odds'

export interface Outcome {
    status: SettledStatus
    /** Total returned, stake included. Omitted: worked out from the result. */
    payout?: number
}

export interface SettleOptions {
    /** Change the result of a bet that is already settled. */
    correction?: boolean
}

/** What `settle` needs of the bet. */
export type Settleable = Pick<Bet, 'id' | 'status' | 'stake' | 'oddsAmerican'>

/**
 * The payout a result pays when none is given: stake × decimal odds on a
 * win, the stake back on a push or a void, nothing on a loss.
 */
export function defaultPayout(
    bet: Pick<Bet, 'stake' | 'oddsAmerican'>,
    status: SettledStatus,
): number {
    switch (status) {
        case 'WON':
            return bet.stake * americanToDecimal(bet.oddsAmerican)
        case 'PUSH':
        case 'VOID':
            return bet.stake
        case 'LOST':
            return 0
    }
}

/** Settle `bet` with `outcome` at `now`; refuses a second settlement unless it's a correction. */
export function settle(
    bet: Settleable,
    outcome: Outcome,
    now: Date,
    options: SettleOptions = {},
): Settlement {
    if (bet.status !== 'PENDING' && !options.correction) {
        throw new ValidationError(
            `Invalid settlement: bet ${bet.id} is already settled (${bet.status}). To change its result, settle it again as a correction.`,
        )
    }
    if (
        outcome.payout !== undefined &&
        !(Number.isFinite(outcome.payout) && outcome.payout >= 0)
    ) {
        throw new ValidationError(
            `Invalid payout: must be zero or more (got ${outcome.payout})`,
        )
    }
    return {
        status: outcome.status,
        payout: outcome.payout ?? defaultPayout(bet, outcome.status),
        settledAt: now,
    }
}
