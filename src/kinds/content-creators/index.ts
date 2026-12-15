// The ContentCreator kind, as the registry receives it (ADR 0011, #230). It
// replaces five hand-written tools and `ContentCreatorsController`.

import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    ContentCreatorFilterInput,
    ContentCreatorSchema,
    CreateContentCreatorInput,
    CreateContentCreatorRequestSchema,
    ListContentCreatorsQuerySchema,
    UpdateContentCreatorInput,
    UpdateContentCreatorRequestSchema,
} from './definition'
import {
    type ContentCreator,
    type ContentCreatorChanges,
    draftContentCreator,
    patchContentCreator,
} from './domain'
import { createMemoryContentCreatorRepository } from './memory-repository'
import {
    contentCreatorReviewTargets,
    createPrismaContentCreatorRepository,
} from './prisma-repository'

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): ContentCreatorChanges {
    const changes: ContentCreatorChanges = {}
    for (const field of ['name', 'description', 'website'] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
    }
    return changes
}

/** As published: dates as ISO strings, absent optional fields omitted. */
function toContentCreatorResource(creator: ContentCreator) {
    return {
        id: creator.id,
        name: creator.name,
        ...(creator.description !== null && {
            description: creator.description,
        }),
        ...(creator.website !== null && { website: creator.website }),
        createdAt: creator.createdAt.toISOString(),
        updatedAt: creator.updatedAt.toISOString(),
    }
}

export const contentCreators = defineResourceKind({
    name: 'content-creator',
    plural: 'content-creators',
    label: 'Content creator',
    labelPlural: 'Content creators',
    // The names these surfaces have always used.
    keys: { list: 'creators', deleted: 'cc' },
    schemas: {
        resource: ContentCreatorSchema,
        create: CreateContentCreatorInput,
        update: UpdateContentCreatorInput,
        filter: ContentCreatorFilterInput,
    },
    http: {
        createBody: CreateContentCreatorRequestSchema,
        updateBody: UpdateContentCreatorRequestSchema,
        listQuery: ListContentCreatorsQuerySchema,
    },
    draft: (input) => draftContentCreator(changesFrom(input)),
    patch: (input) => patchContentCreator(changesFrom(input)),
    filter: (input) => ({
        search: (input.search as string | undefined) || undefined,
    }),
    toResource: toContentCreatorResource,
    repositories: {
        production: () => createPrismaContentCreatorRepository(),
        memory: (clock) => createMemoryContentCreatorRepository(clock),
        reviewTargets: contentCreatorReviewTargets,
    },
    // A content creator is a `Creator`, a table every kind shares (#233).
    prismaModels: [],
})
