// The Author kind, as the registry receives it (ADR 0011, #230). It replaces
// five hand-written tools and `AuthorsController`.
//
// Get and list publish an author with their books, as `{ id, title }`, the
// shape the contract has always declared; the old tools sent the raw link
// rows instead, which the website read as blank titles.

import { defineResourceKind, type KindInput } from '../resource-kind'
import { tsoaControllerDocs } from '../tsoa-contract'
import {
    AuthorFilterInput,
    AuthorSchema,
    AuthorWithBooksSchema,
    CreateAuthorInput,
    CreateAuthorRequestSchema,
    ListAuthorsQuerySchema,
    ListAuthorsResponseSchema,
    UpdateAuthorInput,
    UpdateAuthorRequestSchema,
} from './definition'
import {
    type Author,
    type AuthorChanges,
    draftAuthor,
    patchAuthor,
} from './domain'
import { createMemoryAuthorRepository } from './memory-repository'
import {
    authorReviewTargets,
    createPrismaAuthorRepository,
} from './prisma-repository'

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): AuthorChanges {
    const changes: AuthorChanges = {}
    for (const field of ['name', 'bio', 'website'] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
    }
    return changes
}

/** As published: dates as ISO strings, absent optional fields omitted. */
function toAuthorResource(author: Author) {
    return {
        id: author.id,
        name: author.name,
        ...(author.bio !== null && { bio: author.bio }),
        ...(author.website !== null && { website: author.website }),
        createdAt: author.createdAt.toISOString(),
        updatedAt: author.updatedAt.toISOString(),
    }
}

function toAuthorWithBooks(author: Author) {
    return {
        ...toAuthorResource(author),
        books: author.books.map(({ id, title }) => ({ id, title })),
        bookCount: author.books.length,
    }
}

export const authors = defineResourceKind({
    name: 'author',
    plural: 'authors',
    label: 'Author',
    labelPlural: 'Authors',
    schemas: {
        resource: AuthorSchema,
        detail: AuthorWithBooksSchema,
        create: CreateAuthorInput,
        update: UpdateAuthorInput,
        filter: AuthorFilterInput,
    },
    http: {
        createBody: CreateAuthorRequestSchema,
        updateBody: UpdateAuthorRequestSchema,
        listQuery: ListAuthorsQuerySchema,
        listResponse: ListAuthorsResponseSchema,
        idDescription: 'Author ID',
        // What `AuthorsController` documented.
        docs: tsoaControllerDocs({
            singular: 'author',
            plural: 'authors',
            article: 'an',
        }),
    },
    toolDescriptions: {
        get: 'Get an author by ID with their books (public)',
        list: 'List authors with optional search filter (public)',
        update: "Update an existing author's details (admin only)",
        delete: 'Delete an author (cascades to book associations) (admin only)',
    },
    draft: (input) => draftAuthor(changesFrom(input)),
    patch: (input) => patchAuthor(changesFrom(input)),
    filter: (input) => ({
        search: (input.search as string | undefined) || undefined,
    }),
    toResource: toAuthorResource,
    toDetail: toAuthorWithBooks,
    repositories: {
        production: () => createPrismaAuthorRepository(),
        memory: (clock) => createMemoryAuthorRepository(clock),
        reviewTargets: authorReviewTargets,
    },
    // Authors are creators, which every work kind shares (`CATALOG_MODELS`).
    prismaModels: [],
})
