// The betting value objects (#242): American odds and a stake. Each is a
// number that has passed its rule, branded so an unchecked number can't stand
// in for one.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import { ValidationError } from '../../domain/errors'

/** A whole number, +100 or more or -100 or less: +150 wins 150 per 100 staked. */
export type AmericanOdds = number & { readonly __brand: 'AmericanOdds' }

/** An amount risked: a finite number above zero. */
export type Stake = number & { readonly __brand: 'Stake' }

/** `field` names the input in the error, e.g. "closingOddsAmerican". */
export function americanOdds(
    value: number,
    field = 'oddsAmerican',
): AmericanOdds {
    if (!Number.isInteger(value) || Math.abs(value) < 100) {
        throw new ValidationError(
            `Invalid ${field}: American odds are whole numbers of +100 or more, or -100 or less (got ${value})`,
        )
    }
    return value as AmericanOdds
}

export function stake(value: number): Stake {
    if (!Number.isFinite(value) || value <= 0) {
        throw new ValidationError(
            `Invalid stake: must be more than zero (got ${value})`,
        )
    }
    return value as Stake
}

/** Decimal odds: the total returned per 1 staked, stake included. */
export function americanToDecimal(odds: number): number {
    return odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds
}
