// Series: a kind's entries grouped and ordered, reviewable as a whole (#274).
//
// A series belongs to one kind: the Witcher books and the Witcher games are
// two series. An entry keeps its own row and its own reviews; it gains a
// place in a series, `seriesId` and an optional `seriesPosition`.
//
// Position is release order of the main entries, from 1. A spin-off, a
// prequel or a side story may be in a series with no position. Positions are
// unique within a series; the database says so too.
//
// Pure: imports only from `src/domain/`.

import { ValidationError } from './errors'

/** Where an entry sits: its series and its place in it, both optional. */
export interface SeriesPlacement {
    seriesId: number | null
    seriesPosition: number | null
}

/** A placement change, as a caller gives it. Undefined leaves a field alone. */
export interface SeriesPlacementChanges {
    seriesId?: number | null
    seriesPosition?: number | null
}

/** A filter on entries by series. */
export interface SeriesFilter {
    seriesId?: number
}

export const SERIES_POSITION_TAKEN = 'That position in the series is taken'

function checkId(id: number): number {
    if (!Number.isInteger(id) || id < 1) {
        throw new ValidationError(
            'Invalid seriesId: must be a positive integer',
        )
    }
    return id
}

function checkPosition(position: number): number {
    if (!Number.isInteger(position) || position < 1) {
        throw new ValidationError(
            'Invalid seriesPosition: must be a whole number from 1',
        )
    }
    return position
}

/** A new entry's placement. A position needs a series. */
export function draftPlacement(input: SeriesPlacementChanges): SeriesPlacement {
    const seriesId = input.seriesId == null ? null : checkId(input.seriesId)
    const position =
        input.seriesPosition == null
            ? null
            : checkPosition(input.seriesPosition)
    if (position !== null && seriesId === null) {
        throw new ValidationError('Invalid seriesPosition: give a seriesId too')
    }
    return { seriesId, seriesPosition: position }
}

/**
 * A placement change. Only the fields given change, except that leaving a
 * series (`seriesId: null`) drops the position with it. A position alone
 * moves the entry within the series it's in; an entry in none is refused by
 * the store, which knows.
 */
export function patchPlacement(
    input: SeriesPlacementChanges,
): Partial<SeriesPlacement> {
    const patch: Partial<SeriesPlacement> = {}
    if (input.seriesId !== undefined) {
        patch.seriesId =
            input.seriesId === null ? null : checkId(input.seriesId)
    }
    if (input.seriesPosition !== undefined) {
        patch.seriesPosition =
            input.seriesPosition === null
                ? null
                : checkPosition(input.seriesPosition)
    }
    if (patch.seriesId === null) {
        if (patch.seriesPosition != null) {
            throw new ValidationError(
                'Invalid seriesPosition: an entry leaving its series has no position',
            )
        }
        patch.seriesPosition = null
    }
    return patch
}

/**
 * The placement after `patch`, from `current`. Throws when it leaves a
 * position with no series: the store calls this against the stored row.
 */
export function placementAfter(
    current: SeriesPlacement,
    patch: Partial<SeriesPlacement>,
): SeriesPlacement {
    const next: SeriesPlacement = {
        seriesId:
            patch.seriesId === undefined ? current.seriesId : patch.seriesId,
        seriesPosition:
            patch.seriesPosition === undefined
                ? current.seriesPosition
                : patch.seriesPosition,
    }
    if (next.seriesPosition !== null && next.seriesId === null) {
        throw new ValidationError(
            'Invalid seriesPosition: the entry is in no series',
        )
    }
    return next
}

/**
 * The order of a series' entries: by position, the unpositioned last, then
 * oldest first, then id.
 */
export function seriesOrder(
    a: SeriesPlacement & { id: number; createdAt: Date },
    b: SeriesPlacement & { id: number; createdAt: Date },
): number {
    const pa = a.seriesPosition ?? Number.POSITIVE_INFINITY
    const pb = b.seriesPosition ?? Number.POSITIVE_INFINITY
    if (pa !== pb) return pa < pb ? -1 : 1
    return a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id
}

/** Whether an entry passes a series filter. */
export function inSeries(
    placement: SeriesPlacement,
    filter: SeriesFilter,
): boolean {
    return (
        filter.seriesId === undefined || placement.seriesId === filter.seriesId
    )
}
