// The Series kind, as the registry receives it (#274). A series is a kind
// like the others, so it gets its tools, routes, audit entries and reviews
// (`/api/series/{id}/reviews`) from the factory.

import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    CreateSeriesInput,
    SeriesFilterInput,
    SeriesSchema,
    UpdateSeriesInput,
} from './definition'
import {
    draftSeries,
    patchSeries,
    type Series,
    type SeriesChanges,
    type SeriesListFilter,
} from './domain'
import { createMemorySeriesRepository } from './memory-repository'
import {
    createPrismaSeriesRepository,
    SERIES_KINDS,
    SERIES_MODEL,
    seriesReviewTargets,
} from './prisma-repository'

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): SeriesChanges {
    const changes: SeriesChanges = {}
    if (input.kind !== undefined) changes.kind = input.kind as string
    if (input.title !== undefined) changes.title = input.title as string
    if (input.description !== undefined) {
        changes.description = input.description as string | null
    }
    return changes
}

/** As published: dates as ISO strings, an absent description omitted. */
function toSeriesResource(series: Series) {
    return {
        id: series.id,
        kind: series.kind,
        title: series.title,
        ...(series.description !== null && {
            description: series.description,
        }),
        rating: series.rating,
        review: series.review,
        ratedAt: series.ratedAt?.toISOString() ?? null,
        createdAt: series.createdAt.toISOString(),
        updatedAt: series.updatedAt.toISOString(),
    }
}

export const series = defineResourceKind({
    name: 'series',
    plural: 'series',
    label: 'Series',
    labelPlural: 'Series',
    schemas: {
        resource: SeriesSchema,
        create: CreateSeriesInput,
        update: UpdateSeriesInput,
        filter: SeriesFilterInput,
    },
    http: { idDescription: 'Series ID' },
    toolDescriptions: {
        create: 'Create a series of books, movies or games. Put entries in it with their own create/update tools (seriesId, seriesPosition) (admin only)',
        get: 'Get a series by ID, with its rating and review. Its entries: list-books/list-movies/list-videogames with seriesId (public)',
        list: 'List series, optionally of one kind (public)',
        update: "Update a series' title or description (admin only)",
        delete: 'Delete a series. Its entries stay, out of any series; its reviews go (admin only)',
    },
    draft: (input) => draftSeries(changesFrom(input), SERIES_KINDS),
    patch: (input) => patchSeries(changesFrom(input)),
    filter: (input): SeriesListFilter => ({
        kind: (input.kind as string | undefined) || undefined,
        search: (input.search as string | undefined) || undefined,
    }),
    toResource: toSeriesResource,
    repositories: {
        production: () => createPrismaSeriesRepository(),
        memory: (clock) => createMemorySeriesRepository(clock),
        reviewTargets: seriesReviewTargets,
    },
    prismaModels: [SERIES_MODEL],
})
