// What the work kinds share for series (#274): the fields that place an
// entry in a series, on the way in (tool inputs, REST bodies, the list
// filter) and out (the resource), and the in-memory adapters' rules.
//
// The rules themselves are the domain's: `src/domain/series.ts`.

import { z } from 'zod'
import '../openapi/extend'
import {
    inSeries,
    placementAfter,
    SERIES_POSITION_TAKEN,
    type SeriesFilter,
    type SeriesPlacement,
    type SeriesPlacementChanges,
    seriesOrder,
} from '../domain/series'
import type { KindInput } from './resource-kind'

const seriesIdText =
    'The series this entry belongs to (a series of the same kind)'
const positionText =
    'Its place in the series, from 1, in release order. Leave it out for a spin-off'

/** Creating an entry: optionally in a series. */
export const CreatePlacementFields = {
    seriesId: z.number().optional().describe(seriesIdText),
    seriesPosition: z.number().optional().describe(positionText),
}

/**
 * Changing an entry. Null takes it out of its series (and drops the
 * position); a position alone moves it within the series it's in.
 */
export const UpdatePlacementFields = {
    seriesId: z
        .number()
        .nullable()
        .optional()
        .describe(`${seriesIdText}. Null takes it out of its series`),
    seriesPosition: z
        .number()
        .nullable()
        .optional()
        .describe(`${positionText}. Null clears it`),
}

/** On the published resource: absent when the entry is in no series. */
export const PlacementResourceFields = {
    seriesId: z
        .number()
        .optional()
        .describe('The series this entry belongs to'),
    seriesPosition: z
        .number()
        .optional()
        .describe('Its place in the series, from 1'),
}

/** The list filter. */
export const PlacementFilterFields = {
    seriesId: z
        .number()
        .optional()
        .describe("Only this series' entries, in series order"),
}

/** Loose input → placement changes. Only present fields are copied. */
export function placementChanges(input: KindInput): SeriesPlacementChanges {
    const changes: SeriesPlacementChanges = {}
    if (input.seriesId !== undefined) {
        changes.seriesId = input.seriesId as number | null
    }
    if (input.seriesPosition !== undefined) {
        changes.seriesPosition = input.seriesPosition as number | null
    }
    return changes
}

/** Loose input → the series filter. */
export function placementFilter(input: KindInput): SeriesFilter {
    return input.seriesId === undefined || input.seriesId === null
        ? {}
        : { seriesId: input.seriesId as number }
}

/** As published: the fields only when set. */
export function placementResource(placement: SeriesPlacement) {
    return {
        ...(placement.seriesId !== null && { seriesId: placement.seriesId }),
        ...(placement.seriesPosition !== null && {
            seriesPosition: placement.seriesPosition,
        }),
    }
}

type Placed = SeriesPlacement & { id: number; createdAt: Date }

/**
 * The in-memory adapters' share of the rules, as `MemoryCatalogMapping`
 * options. They can't see the series, so a series that doesn't exist or is
 * of another kind is the Prisma adapter's to refuse (tested against
 * Postgres); position rules hold in both.
 */
export const placementMemoryRules = {
    uniqueTogether: [
        {
            fields: ['seriesId', 'seriesPosition'] as (
                | 'seriesId'
                | 'seriesPosition'
            )[],
            conflict: SERIES_POSITION_TAKEN,
        },
    ],
    orderFor: (filter: SeriesFilter) =>
        filter.seriesId === undefined
            ? undefined
            : (a: Placed, b: Placed) => seriesOrder(a, b),
    validate: (row: SeriesPlacement) => {
        placementAfter(row, {})
    },
}

export { inSeries }
