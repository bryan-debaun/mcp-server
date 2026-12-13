// The odds-analysis use cases (#129, #259): one implementation behind both
// the MCP tools (`src/tools/odds`) and the REST routes (`./routes`). Reads
// only: nothing here writes, and nothing needs the database.

import {
    getEventOdds,
    getEvents,
    getOdds,
    getScores,
    getSports,
    type OddsApiEventOdds,
    type OddsApiOutcome,
} from '../adapters/odds/the-odds-api'
import {
    americanToDecimal,
    devig,
    evPerUnit,
    findArbitrage,
} from '../tools/odds/odds-math'

export interface OddsScope {
    markets?: string
    regions?: string
}

/** An event's odds, trimmed to what's useful for analysis. */
export function shapeEventOdds(e: OddsApiEventOdds) {
    return {
        eventId: e.id,
        commenceTime: e.commence_time,
        matchup: `${e.away_team} @ ${e.home_team}`,
        books: e.bookmakers.map((b) => ({
            book: b.title,
            markets: b.markets.map((m) => ({
                market: m.key,
                outcomes: m.outcomes.map((o) => ({
                    name: o.name,
                    price: o.price,
                    point: o.point,
                })),
            })),
        })),
    }
}

export async function listSports() {
    const sports = await getSports()
    return { count: sports.length, sports }
}

export async function listEvents(sport: string) {
    const events = await getEvents(sport)
    return { count: events.length, events }
}

/** Odds for every upcoming event in a sport. */
export async function sportOdds(sport: string, scope: OddsScope = {}) {
    const events = await getOdds(sport, scope)
    return { count: events.length, events: events.map(shapeEventOdds) }
}

/** Odds for one event (supports richer markets and props). */
export async function eventOdds(
    sport: string,
    eventId: string,
    scope: OddsScope = {},
) {
    return shapeEventOdds(await getEventOdds(sport, eventId, scope))
}

export async function recentScores(sport: string, daysFrom?: number) {
    const scores = await getScores(sport, daysFrom)
    return { count: scores.length, scores }
}

const identity = (o: OddsApiOutcome) =>
    o.point != null ? `${o.name} ${o.point}` : o.name

export interface PositiveEvOpportunity {
    event: string
    market: string
    outcome: string
    book: string
    price: number
    fairProb: number
    ev: number
    edgePct: number
}

/**
 * Prices that beat the no-vig consensus across books. The consensus for an
 * outcome is the average of each book's devigged fair probability.
 */
export async function findPositiveEv(
    sport: string,
    { markets = 'h2h', regions = 'us' }: OddsScope = {},
    threshold = 0.02,
) {
    const games = await getOdds(sport, { markets, regions })
    const opps: PositiveEvOpportunity[] = []

    for (const game of games) {
        // marketKey -> identity -> { fairs, prices }
        const byMarket = new Map<
            string,
            Map<
                string,
                { fairs: number[]; prices: { book: string; price: number }[] }
            >
        >()

        for (const bk of game.bookmakers) {
            for (const m of bk.markets) {
                if (m.outcomes.length < 2) continue
                const fair = devig(m.outcomes.map((o) => o.price)).fairProbs
                const ids = byMarket.get(m.key) ?? new Map()
                m.outcomes.forEach((o, i) => {
                    const id = identity(o)
                    const slot = ids.get(id) ?? { fairs: [], prices: [] }
                    slot.fairs.push(fair[i])
                    slot.prices.push({ book: bk.title, price: o.price })
                    ids.set(id, slot)
                })
                byMarket.set(m.key, ids)
            }
        }

        for (const [marketKey, ids] of byMarket) {
            for (const [id, slot] of ids) {
                const consensus =
                    slot.fairs.reduce((a, b) => a + b, 0) / slot.fairs.length
                for (const { book, price } of slot.prices) {
                    const ev = evPerUnit(consensus, price)
                    if (ev >= threshold) {
                        opps.push({
                            event: `${game.away_team} @ ${game.home_team}`,
                            market: marketKey,
                            outcome: id,
                            book,
                            price,
                            fairProb: Math.round(consensus * 1e4) / 1e4,
                            ev,
                            edgePct: Math.round(ev * 1e4) / 1e2,
                        })
                    }
                }
            }
        }
    }

    opps.sort((a, b) => b.ev - a.ev)
    return {
        threshold,
        count: opps.length,
        opportunities: opps.slice(0, 50),
        note: 'Consensus = average no-vig fair prob across books. Most reliable for h2h; verify lines before betting.',
    }
}

/** Cross-book arbitrage on h2h markets, from the best price per outcome. */
export async function findArbitrageOpportunities(
    sport: string,
    { markets = 'h2h', regions = 'us' }: OddsScope = {},
) {
    const games = await getOdds(sport, { markets, regions })
    const arbs: Array<
        { event: string; market: string } & ReturnType<typeof findArbitrage>
    > = []

    for (const game of games) {
        // h2h only: pairing is unambiguous (no points).
        const best = new Map<string, { american: number; book: string }>()
        for (const bk of game.bookmakers) {
            for (const m of bk.markets) {
                if (m.key !== 'h2h') continue
                for (const o of m.outcomes) {
                    const cur = best.get(o.name)
                    if (
                        !cur ||
                        americanToDecimal(o.price) >
                            americanToDecimal(cur.american)
                    ) {
                        best.set(o.name, { american: o.price, book: bk.title })
                    }
                }
            }
        }
        if (best.size < 2) continue
        const outcomes = [...best.entries()].map(([label, v]) => ({
            label: `${label} @ ${v.book}`,
            american: v.american,
        }))
        const arb = findArbitrage(outcomes)
        if (arb.isArb) {
            arbs.push({
                event: `${game.away_team} @ ${game.home_team}`,
                market: 'h2h',
                ...arb,
            })
        }
    }

    arbs.sort((a, b) => b.profitPct - a.profitPct)
    return {
        count: arbs.length,
        arbitrage: arbs,
        note: 'Covers h2h only. Arbs are rare, move fast, and books may limit/void — verify before acting.',
    }
}
