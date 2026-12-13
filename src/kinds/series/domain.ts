// The Series aggregate and its rules (#274). Pure: imports only from
// `src/domain/` (enforced by Biome).
//
// A series is of one kind, chosen when it's made and never changed: its
// entries are of that kind, and moving the series would strand them. Its
// entries aren't part of it; an entry names its series (`SeriesPlacement`,
// `src/domain/series.ts`), so a kind's list filtered by `seriesId` reads
// them. What it shows as its `rating`, `review` and `ratedAt` comes from its
// own reviews, as a book's does.

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'
import type { Rating } from '../../domain/rating'

/** A series as read. `kind` is a work kind's name: "book". */
export interface Series {
    id: number
    kind: string
    title: string
    description: string | null
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new series, already validated. */
export interface SeriesDraft {
    kind: string
    title: string
    description: string | null
}

/** A validated change. The kind never changes. */
export type SeriesPatch = Partial<Omit<SeriesDraft, 'kind'>>

export interface SeriesListFilter {
    kind?: string
    /** Case-insensitive match on title or description. */
    search?: string
}

export type SeriesRepository = CatalogRepository<
    Series,
    SeriesDraft,
    SeriesPatch,
    SeriesListFilter
>

/** What a caller may supply (before validation). */
export interface SeriesChanges {
    kind?: string
    title?: string
    description?: string | null
}

/** A second series of a kind with the same title. Both adapters say this. */
export const SERIES_TITLE_TAKEN =
    'A series of that kind with that title already exists'

function checkTitle(title: string | undefined): string {
    if (title === undefined || title.trim() === '') {
        throw new ValidationError('Invalid title: must not be empty')
    }
    return title
}

/** Validate a new series. `kinds`: the work kinds a series may be of. */
export function draftSeries(
    input: SeriesChanges,
    kinds: readonly string[],
): SeriesDraft {
    if (input.kind === undefined || !kinds.includes(input.kind)) {
        throw new ValidationError(
            `Invalid kind: expected one of ${kinds.join(', ')}`,
        )
    }
    return {
        kind: input.kind,
        title: checkTitle(input.title),
        description: input.description ?? null,
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchSeries(input: SeriesChanges): SeriesPatch {
    if (input.kind !== undefined) {
        throw new ValidationError(
            'Invalid kind: a series keeps the kind it was made with',
        )
    }
    const patch: SeriesPatch = {}
    if (input.title !== undefined) patch.title = checkTitle(input.title)
    if (input.description !== undefined) patch.description = input.description
    return patch
}
