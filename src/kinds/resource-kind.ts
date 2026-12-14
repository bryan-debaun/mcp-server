// `defineResourceKind()`: one definition per catalog kind becomes everything
// that used to be hand-written per kind (ADR 0011, #229):
//
//   - the use cases (list/get/create/update/remove), shared by both surfaces;
//   - the five MCP tools, with input and output schemas;
//   - the five REST routes, through `defineRoute` (so the OpenAPI paths and
//     components come with them);
//   - the audit-log entity mapping;
//   - the no-database registration (the Prisma models the kind owns).
//
// A kind lives in `src/kinds/<kind>/` and is one line in `src/kinds/index.ts`.
// Anything a kind needs beyond its own CRUD goes in `additional`, so it never
// has to edit a shared file.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { type ZodRawShape, z } from 'zod'
import '../openapi/extend'
import type { Services } from '../composition'
import type { CatalogRepository, Clock } from '../domain/catalog-repository'
import { type WorkKind, workKind } from '../domain/work-kind'
import { servicesOf } from '../http/services'
import { defineRoute, type ZodRoute } from '../http/zod-route'
import type { ReviewTargets } from '../reviews/prisma-repository'
import { REVIEWS_SEGMENT, subjectReviewRoutes } from '../reviews/routes'
import { registerTool } from '../tools/registration'
import { createErrorResult } from '../tools/results'
import { pageCount, pageTotal } from './page'

export type AnyRepository = CatalogRepository<any, any, any, any>

/** Loose input, as a tool call or request body delivers it. */
export type KindInput = Record<string, unknown>

/** A page of a kind's resources, under the kind's plural name. */
export type KindPage = Record<string, unknown> & {
    total: number
    count: number
    limit: number
    offset: number
}

/** The use cases of one kind. The tools and the routes both call these. */
export interface KindOperations {
    list(input: KindInput): Promise<KindPage>
    get(id: number): Promise<object>
    create(input: KindInput): Promise<object>
    update(id: number, input: KindInput): Promise<object>
    remove(id: number): Promise<object>
}

type Action = 'create' | 'get' | 'list' | 'update' | 'delete'

/**
 * A route's documentation, beyond what the factory writes itself. For a kind
 * whose published contract carries it (summaries, extra documented statuses).
 */
export interface RouteDocs {
    summary?: string
    description?: string
    /** The request body's description. */
    body?: string
    /** Documented statuses besides success, added to any the factory writes. */
    errors?: Record<number, string>
}

/** Documentation for each of a kind's routes. */
export type KindDocs = Partial<Record<Action, RouteDocs>>

/**
 * The escape hatch: resources a kind owns besides its own CRUD, e.g. Team,
 * League and Venue for a sports-game kind (ADR 0011). They're contributed
 * through the registry like everything else, so no shared file changes.
 */
export interface AdditionalResources {
    /** Extra REST routes, declared with `defineRoute`. */
    routes?: ZodRoute[]
    /** Extra MCP tools. */
    registerTools?(server: McpServer, services: Services): void
    /** Audit entities for the extra routes: URL segment → entity name. */
    auditEntities?: Record<string, string>
    /** Prisma models the extras own. */
    prismaModels?: string[]
}

export interface ResourceKindDefinition<
    View,
    Draft,
    Patch,
    Filter,
    Resource extends object,
> {
    /** Lower case, singular: "movie". The `WorkKind`, and the suffix of most tool names. */
    name: string
    /** Lower case, plural: "movies". The list tool's suffix and the list result's key. */
    plural: string
    /** For people, singular, sentence case: "Movie", "Video game". REST messages and docs. */
    label: string
    /** For people, plural: "Movies", "Video games". */
    labelPlural: string
    /**
     * The type name: schema and operation names, the OpenAPI tag, tool titles.
     * Defaults to the label in PascalCase ("Video game" → "VideoGame").
     */
    typeName?: string
    /** Plural type name. Defaults to `labelPlural` in PascalCase. */
    typeNamePlural?: string
    /**
     * Keys in results, where they differ from the names: the list's array
     * (default `plural`) and the deleted resource in the delete tool's result
     * (default `name`).
     */
    keys?: { list?: string; deleted?: string }
    /** The URL segment under `/api`. Defaults to `plural`. */
    segment?: string

    schemas: {
        /** The resource as published: an OpenAPI component, and what the tools return. */
        resource: z.ZodObject
        /**
         * The fuller representation `get` and `list` publish, e.g. an author
         * with their books. Needs `toDetail`. Defaults to `resource`.
         */
        detail?: z.ZodObject
        /** Tool input for create. */
        create: ZodRawShape
        /** Tool input for update, without `id` (the factory adds it). */
        update: ZodRawShape
        /** Tool input for list, without `limit`/`offset` (the factory adds them). */
        filter: ZodRawShape
    }

    /**
     * REST shapes where they differ from the tool inputs. Left out, each is
     * derived: the bodies are the tool inputs made strict, the query is the
     * filter plus paging. A kind with a published contract to keep overrides
     * them so the spec doesn't move.
     */
    http?: {
        createBody?: z.ZodType
        updateBody?: z.ZodType
        listQuery?: z.ZodObject
        /** The list response, under the list key. */
        listResponse?: z.ZodObject
        /** The `id` path parameter's description. */
        idDescription?: string
        /** Per-route documentation. */
        docs?: KindDocs
    }

    /** Turn loose input into the domain's terms; the domain validates. */
    draft(input: KindInput, now: Date): Draft
    patch(input: KindInput, now: Date): Patch
    filter(input: KindInput): Filter

    /** A domain view → the published representation. */
    toResource(view: View): Resource
    /** A domain view → the `detail` representation. */
    toDetail?(view: View): object
    /**
     * Whether `list` publishes the detail too. False keeps lists to the
     * resource, for a detail too heavy to repeat on every row (an album's
     * tracks). Defaults to true.
     */
    detailInLists?: boolean

    repositories: {
        /** The Prisma adapter. */
        production(): CatalogRepository<View, Draft, Patch, Filter>
        /** The in-memory adapter, for tests. */
        memory(clock: Clock): CatalogRepository<View, Draft, Patch, Filter>
        /** How the Prisma review adapter files this kind's reviews (#238). */
        reviewTargets(): ReviewTargets
    }

    /** Prisma models the kind owns (the no-database registration). */
    prismaModels: string[]

    /** Tool descriptions, where the defaults read badly ("a" vs "an"). */
    toolDescriptions?: Partial<Record<Action, string>>

    additional?: AdditionalResources
}

/** A kind, ready for the registry. */
export interface ResourceKind {
    name: WorkKind
    /** The URL segment under `/api`. */
    segment: string
    /** URL segment → audit entity name, for this kind and its extras. */
    auditEntities: Record<string, string>
    /** Prisma models the kind and its extras own. */
    prismaModels: string[]
    /** The REST routes: the kind's own, its reviews' and its extras'. */
    routes: ZodRoute[]
    /** How the Prisma review adapter files this kind's reviews. */
    reviewTargets(): ReviewTargets
    createOperations(repository: AnyRepository, clock: Clock): KindOperations
    productionRepository(): AnyRepository
    memoryRepository(clock: Clock): AnyRepository
    /** Register the MCP tools, the kind's own and its extras'. */
    registerTools(server: McpServer, services: Services): void
}

const DEFAULT_LIMIT = 50

/** "Video game" → "VideoGame". */
function pascalCase(words: string): string {
    return words
        .split(/\s+/)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join('')
}

/** The operations for `name`, from the services the app was built with. */
export function operationsOf(services: Services, name: string): KindOperations {
    const ops = services.kinds.get(name)
    if (!ops) throw new Error(`no services for kind "${name}"`)
    return ops
}

/** A success result carrying both the JSON text and the structured value. */
function success(data: object): CallToolResult {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        structuredContent: data as Record<string, unknown>,
    }
}

async function toolResult(fn: () => Promise<object>): Promise<CallToolResult> {
    try {
        return success(await fn())
    } catch (error) {
        return createErrorResult(
            error instanceof Error ? error.message : String(error),
        )
    }
}

export function defineResourceKind<
    View,
    Draft,
    Patch,
    Filter,
    Resource extends object,
>(
    def: ResourceKindDefinition<View, Draft, Patch, Filter, Resource>,
): ResourceKind {
    const name = workKind(def.name)
    const segment = def.segment ?? def.plural
    const typeName = def.typeName ?? pascalCase(def.label)
    const typeNamePlural = def.typeNamePlural ?? pascalCase(def.labelPlural)
    const listKey = def.keys?.list ?? def.plural
    const deletedKey = def.keys?.deleted ?? def.name
    // In running text: "a video game".
    const noun = def.label.toLowerCase()
    const nounPlural = def.labelPlural.toLowerCase()
    const extra = def.additional ?? {}
    if (def.schemas.detail && !def.toDetail) {
        throw new Error(`kind "${def.name}": schemas.detail needs toDetail`)
    }
    const detailSchema = def.schemas.detail ?? def.schemas.resource
    const listsDetail = def.detailInLists !== false
    const listedSchema = listsDetail ? detailSchema : def.schemas.resource

    // -- use cases ----------------------------------------------------------

    function createOperations(
        repository: CatalogRepository<View, Draft, Patch, Filter>,
        clock: Clock,
    ): KindOperations {
        const publish = (view: View) => def.toResource(view)
        const publishDetail = (view: View) =>
            def.toDetail ? def.toDetail(view) : def.toResource(view)
        return {
            async list(input) {
                const limit =
                    (input.limit as number | undefined) ?? DEFAULT_LIMIT
                const offset = (input.offset as number | undefined) ?? 0
                const filter = def.filter(input)
                const [found, count] = await Promise.all([
                    repository.list(filter, { limit, offset }),
                    repository.count(filter),
                ])
                const resources = found.map(
                    listsDetail ? publishDetail : publish,
                )
                // `total` is the page's size, as it has always been; `count`
                // is every match, for paging (#275).
                return {
                    [listKey]: resources,
                    total: resources.length,
                    count,
                    limit,
                    offset,
                }
            },
            get: async (id) => publishDetail(await repository.get(id)),
            create: async (input) =>
                publish(await repository.create(def.draft(input, clock()))),
            update: async (id, input) =>
                publish(await repository.update(id, def.patch(input, clock()))),
            remove: async (id) => publish(await repository.delete(id)),
        }
    }

    // -- REST ---------------------------------------------------------------

    const ops = (req: Parameters<typeof servicesOf>[0]) =>
        operationsOf(servicesOf(req), name)
    // The operations are typed for any kind; what they return is checked
    // against the declared response schema at runtime (outside production).
    const sent = (result: Promise<object>): Promise<any> => result

    const createBody =
        def.http?.createBody ??
        z
            .object(def.schemas.create)
            .strict()
            .openapi(`Create${typeName}Request`)
    const updateBody =
        def.http?.updateBody ??
        z
            .object(def.schemas.update)
            .strict()
            .openapi(`Update${typeName}Request`)
    const listQuery =
        def.http?.listQuery ??
        z.object({
            ...def.schemas.filter,
            limit: z.number().optional(),
            offset: z.number().optional(),
        })
    const listResponse =
        def.http?.listResponse ??
        z
            .object({
                [listKey]: z.array(listedSchema),
                total: pageTotal,
                count: pageCount,
            })
            .openapi(`List${typeNamePlural}Response`, {
                additionalProperties: false,
            })
    const idDescription = def.http?.idDescription
    const idParams = z.object({
        id: idDescription ? z.number().describe(idDescription) : z.number(),
    })
    const notFound = { 404: `${def.label} not found` }
    // A route's own docs: summary, description and its documented statuses.
    const docsFor = (action: Action, errors: Record<number, string> = {}) => {
        const docs = def.http?.docs?.[action] ?? {}
        return {
            summary: docs.summary,
            description: docs.description,
            errors: { ...errors, ...docs.errors },
        }
    }
    const bodyDescription = (action: Action) => def.http?.docs?.[action]?.body
    const tags = [typeNamePlural]
    const base = `/api/${segment}`
    const read = [{ api_key: [] }]
    const write = [{ jwt: ['admin'] }]

    const ownRoutes = [
        defineRoute({
            method: 'get',
            path: base,
            operationId: `List${typeNamePlural}`,
            ...docsFor('list'),
            tags,
            security: read,
            query: listQuery,
            success: {
                status: 200,
                description: `${def.labelPlural} retrieved successfully`,
                schema: listResponse,
            },
            handler: ({ req, query }) =>
                sent(ops(req).list(query as KindInput)),
        }),
        defineRoute({
            method: 'post',
            path: base,
            operationId: `Create${typeName}`,
            ...docsFor('create'),
            tags,
            security: write,
            body: {
                schema: createBody,
                description: bodyDescription('create'),
            },
            success: {
                status: 201,
                description: `${def.label} created successfully`,
                schema: def.schemas.resource,
            },
            handler: ({ req, body }) =>
                sent(ops(req).create(body as KindInput)),
        }),
        defineRoute({
            method: 'get',
            path: `${base}/{id}`,
            operationId: `Get${typeName}`,
            ...docsFor('get', notFound),
            tags,
            security: read,
            params: idParams,
            success: {
                status: 200,
                description: `${def.label} retrieved successfully`,
                schema: detailSchema,
            },
            handler: ({ req, params }) => sent(ops(req).get(params.id)),
        }),
        defineRoute({
            method: 'put',
            path: `${base}/{id}`,
            operationId: `Update${typeName}`,
            ...docsFor('update', notFound),
            tags,
            security: write,
            params: idParams,
            body: {
                schema: updateBody,
                description: bodyDescription('update'),
            },
            success: {
                status: 200,
                description: `${def.label} updated successfully`,
                schema: def.schemas.resource,
            },
            // The path decides which row; an `id` in the body is ignored.
            handler: ({ req, params, body }) =>
                sent(ops(req).update(params.id, body as KindInput)),
        }),
        defineRoute({
            method: 'delete',
            path: `${base}/{id}`,
            operationId: `Delete${typeName}`,
            ...docsFor('delete', notFound),
            tags,
            security: write,
            params: idParams,
            success: {
                status: 200,
                description: `${def.label} deleted successfully`,
                schema: z.object({ success: z.boolean() }),
            },
            handler: async ({ req, params }) => {
                await ops(req).remove(params.id)
                return { success: true }
            },
        }),
    ]

    // -- MCP tools ----------------------------------------------------------

    // Loose, so a client that checks results against the advertised schema
    // accepts the extra fields a resource carries (`statusLabel`).
    const output = def.schemas.resource.loose()
    const detailOutput = detailSchema.loose()
    const listedOutput = listedSchema.loose()
    const descriptions: Record<Action, string> = {
        create: `Create a new ${noun} (admin only)`,
        get: `Get a ${noun} by ID (public)`,
        list: `List ${nounPlural} with optional filters (public)`,
        update: `Update an existing ${noun} (admin only)`,
        delete: `Delete a ${noun} (admin only)`,
        ...def.toolDescriptions,
    }

    function registerOwnTools(server: McpServer, kindOps: KindOperations) {
        registerTool(
            server,
            `create-${def.name}`,
            {
                title: `Create ${typeName}`,
                description: descriptions.create,
                inputSchema: def.schemas.create,
                outputSchema: output,
            },
            (args) => toolResult(() => kindOps.create(args)),
        )
        registerTool(
            server,
            `update-${def.name}`,
            {
                title: `Update ${typeName}`,
                description: descriptions.update,
                inputSchema: {
                    id: z.number().describe(`${def.label} ID`),
                    ...def.schemas.update,
                },
                outputSchema: output,
            },
            ({ id, ...changes }) =>
                toolResult(() => kindOps.update(id, changes)),
        )
        registerTool(
            server,
            `delete-${def.name}`,
            {
                title: `Delete ${typeName}`,
                description: descriptions.delete,
                inputSchema: {
                    id: z.number().describe(`${def.label} ID to delete`),
                },
                outputSchema: z.object({
                    message: z.string(),
                    [deletedKey]: output,
                }),
            },
            ({ id }) =>
                toolResult(async () => ({
                    message: `${typeName} deleted successfully`,
                    [deletedKey]: await kindOps.remove(id),
                })),
        )
        registerTool(
            server,
            `get-${def.name}`,
            {
                title: `Get ${typeName}`,
                description: descriptions.get,
                inputSchema: {
                    id: z.number().describe(`${def.label} ID to retrieve`),
                },
                outputSchema: detailOutput,
            },
            ({ id }) => toolResult(() => kindOps.get(id)),
        )
        registerTool(
            server,
            `list-${def.plural}`,
            {
                title: `List ${typeNamePlural}`,
                description: descriptions.list,
                inputSchema: {
                    ...def.schemas.filter,
                    limit: z
                        .number()
                        .optional()
                        .describe('Maximum number of results (default 50)'),
                    offset: z
                        .number()
                        .optional()
                        .describe('Number of results to skip (default 0)'),
                },
                outputSchema: z.object({
                    [listKey]: z.array(listedOutput),
                    total: pageTotal,
                    count: pageCount,
                    limit: z.number(),
                    offset: z.number(),
                }),
            },
            (args) => toolResult(() => kindOps.list(args)),
        )
    }

    return {
        name,
        segment,
        auditEntities: { [segment]: def.name, ...extra.auditEntities },
        prismaModels: [...def.prismaModels, ...(extra.prismaModels ?? [])],
        routes: [
            ...ownRoutes,
            // Every kind can be reviewed (#238), with no code of its own.
            ...subjectReviewRoutes({
                name: def.name,
                segment,
                typeName,
                label: def.label,
            }),
            ...(extra.routes ?? []),
        ],
        reviewTargets: () => def.repositories.reviewTargets(),
        createOperations: (repository, clock) =>
            createOperations(repository, clock),
        productionRepository: () => def.repositories.production(),
        memoryRepository: (clock) => def.repositories.memory(clock),
        registerTools(server, services) {
            registerOwnTools(server, operationsOf(services, name))
            extra.registerTools?.(server, services)
        },
    }
}

/**
 * Check a registry: kind names, URL segments and Prisma models must not
 * collide. Called once, where the registry is built.
 */
export function checkRegistry(kinds: readonly ResourceKind[]): void {
    const seen = {
        name: new Set<string>(),
        segment: new Set<string>(),
        model: new Set<string>(),
    }
    // The shared review routes live at /api/reviews.
    seen.segment.add(REVIEWS_SEGMENT)
    const claim = (what: keyof typeof seen, value: string) => {
        if (seen[what].has(value)) {
            throw new Error(`two kinds claim the ${what} "${value}"`)
        }
        seen[what].add(value)
    }
    for (const kind of kinds) {
        claim('name', kind.name)
        for (const segment of Object.keys(kind.auditEntities)) {
            claim('segment', segment)
        }
        for (const model of kind.prismaModels) claim('model', model)
    }
}
