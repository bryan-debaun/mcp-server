// Input schemas for the odds-analysis tools (#129) and their REST routes
// (#259). The sport key and event id are placed in The Odds API's URL path,
// so they are held to the characters those ids use.
import { z } from 'zod'

const SportKey = z
    .string()
    .regex(/^[a-z0-9_]+$/, 'Invalid sport key')
    .describe('Sport key (e.g. basketball_nba) — see list-sports')

const EventId = z
    .string()
    .regex(/^[A-Za-z0-9]+$/, 'Invalid event id')
    .describe('Event id, from list-events or get-odds')

/** A comma-separated list of keys, e.g. `h2h,spreads` or `us,us2`. */
const KeyList = (describe: string) =>
    z
        .string()
        .regex(/^[a-z0-9_]+(,[a-z0-9_]+)*$/, 'Invalid list')
        .optional()
        .describe(describe)

/** An American price: -100 or below, or +100 or above. */
const AmericanOdds = z.number().refine((n) => n <= -100 || n >= 100, {
    message: 'Invalid American odds: use -100 or below, or +100 or above',
})

export const ListSportsInputSchema = {}

export const ListEventsInputSchema = {
    sport: SportKey,
}

export const GetOddsInputSchema = {
    sport: SportKey,
    markets: KeyList(
        'Comma-separated markets (h2h,spreads,totals); default h2h',
    ),
    regions: KeyList('Regions (default us)'),
    eventId: EventId.optional().describe(
        'Single event id (richer markets/props) instead of all events',
    ),
}

export const DevigInputSchema = {
    oddsAmerican: z
        .array(AmericanOdds)
        .min(2)
        .describe(
            'American prices for all outcomes of ONE market (e.g. [-110,-110])',
        ),
}

export const FindPositiveEvInputSchema = {
    sport: SportKey,
    markets: KeyList('Markets; default h2h'),
    regions: KeyList('Regions (default us)'),
    threshold: z
        .number()
        .optional()
        .describe('Minimum EV per unit to report (default 0.02 = +2%)'),
}

export const GetScoresInputSchema = {
    sport: SportKey,
    daysFrom: z
        .number()
        .int()
        .min(1)
        .max(3)
        .optional()
        .describe('Include completed games from the last N days (1-3)'),
}

export const FindArbitrageInputSchema = {
    sport: SportKey,
    markets: KeyList('Markets; default h2h'),
    regions: KeyList('Regions (default us)'),
}

const ParlayLegSchema = z.object({
    label: z.string().optional().describe('Leg label (e.g. "Celtics ML")'),
    oddsAmerican: AmericanOdds.describe('Leg American odds'),
    fairProb: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe('Fair win prob (0..1) — enables combined EV'),
})

export const BuildParlayInputSchema = {
    legs: z.array(ParlayLegSchema).min(2).describe('Two or more parlay legs'),
}
