import { OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi'
import express from 'express'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

// The factory itself (#229), driven through a throwaway "widget" kind, so
// these tests pin what any kind gets rather than what Movies happens to do.
// Movies through the factory is test/kinds/movies/movies.test.ts.

// Pin the gateway key so reads behave the same with or without a developer's
// .env.local (see test/http/books-routes.test.ts).
const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})
afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

vi.mock('../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(async () => ({ sub: '3' })),
    resolveAppRole: vi.fn(async () => ({ role: 'admin', isAdmin: true })),
}))

import type { Services } from '../../src/composition'
import type { CatalogRepository } from '../../src/domain/catalog-repository'
import { UnavailableError, ValidationError } from '../../src/domain/errors'
import { installServices } from '../../src/http/services'
import { defineRoute, registerZodRoutes } from '../../src/http/zod-route'
import { createMemoryCatalogRepository } from '../../src/kinds/memory-support'
import {
    checkRegistry,
    defineResourceKind,
    type ResourceKind,
    type ResourceKindDefinition,
} from '../../src/kinds/resource-kind'
import { registry } from '../../src/openapi/registry'
import { createWritingOperations } from '../../src/writing/operations'
import { offlineCatalogOperations } from '../support/catalog-fixtures'
import {
    memoryArticleOperations,
    memoryBetOperations,
    memoryDownloadRequestOperations,
    memoryResumeOperations,
    memoryReviewOperations,
    unconfiguredInstagram,
} from '../support/in-memory-composition'

interface Widget {
    id: number
    name: string
    size: number | null
    createdAt: Date
    updatedAt: Date
}
type WidgetDraft = { name: string; size: number | null }
type WidgetFilter = { minSize?: number }
type WidgetRepo = CatalogRepository<
    Widget,
    WidgetDraft,
    Partial<WidgetDraft>,
    WidgetFilter
>

const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

const WidgetSchema = z
    .object({ id: z.number(), name: z.string(), size: z.number().optional() })
    .openapi('Widget', { additionalProperties: false })

function memoryWidgets(): WidgetRepo {
    return createMemoryCatalogRepository(
        {
            entity: 'Widget',
            unique: ['name'],
            conflict: 'Name already exists',
            matches: (w, f: WidgetFilter) =>
                f.minSize === undefined || (w.size ?? 0) >= f.minSize,
        },
        clock,
    )
}

function definition(
    over: Partial<
        ResourceKindDefinition<
            Widget,
            WidgetDraft,
            Partial<WidgetDraft>,
            WidgetFilter,
            object
        >
    > = {},
) {
    return {
        name: 'widget',
        plural: 'widgets',
        label: 'Widget',
        labelPlural: 'Widgets',
        schemas: {
            resource: WidgetSchema,
            create: {
                name: z.string().describe('Name'),
                size: z.number().optional(),
            },
            update: {
                name: z.string().optional(),
                size: z.number().nullable().optional(),
            },
            filter: { minSize: z.number().optional() },
        },
        draft: (input: any): WidgetDraft => {
            if (!input.name) throw new ValidationError('Invalid name: empty')
            return { name: input.name, size: input.size ?? null }
        },
        patch: (input: any) => {
            const { id: _ignored, ...rest } = input
            return rest
        },
        filter: (input: any) => ({ minSize: input.minSize }),
        toResource: (w: Widget) => ({
            id: w.id,
            name: w.name,
            ...(w.size !== null && { size: w.size }),
            extra: 'tolerated',
        }),
        repositories: {
            production: memoryWidgets,
            memory: memoryWidgets,
            reviewTargets: () => {
                throw new Error('widgets are not stored in Postgres')
            },
        },
        prismaModels: ['widget'],
        ...over,
    }
}

const widgets = defineResourceKind(definition())

let repo: WidgetRepo
let services: Services

function servicesFor(kind: ResourceKind, repository: WidgetRepo): Services {
    return {
        kinds: new Map([[kind.name, kind.createOperations(repository, clock)]]),
        reviews: memoryReviewOperations(clock, { [kind.name]: repository }),
        bets: memoryBetOperations(clock),
        articles: memoryArticleOperations(clock),
        resume: memoryResumeOperations(clock),
        downloadRequests: memoryDownloadRequestOperations(clock),
        catalog: offlineCatalogOperations(),
        instagram: unconfiguredInstagram(clock),
        writing: createWritingOperations(null),
    }
}

beforeEach(() => {
    repo = memoryWidgets()
    services = servicesFor(widgets, repo)
})

// -- the MCP tools ------------------------------------------------------------

function toolsOf(kind: ResourceKind, svc: Services) {
    const registered = new Map<string, { config: any; handler: any }>()
    const server: any = {
        registerTool: (name: string, config: any, handler: any) =>
            registered.set(name, { config, handler }),
    }
    kind.registerTools(server, svc)
    return registered
}

describe('defineResourceKind: MCP tools', () => {
    it('registers the five tools with titles, descriptions and schemas', () => {
        const tools = toolsOf(widgets, services)
        expect([...tools.keys()]).toEqual([
            'create-widget',
            'update-widget',
            'delete-widget',
            'get-widget',
            'list-widgets',
        ])
        const create = tools.get('create-widget')!.config
        expect(create.title).toBe('Create Widget')
        expect(create.description).toBe('Create a new widget (admin only)')
        expect(
            Object.keys(tools.get('update-widget')!.config.inputSchema.shape),
        ).toEqual(['id', 'name', 'size'])
        expect(
            Object.keys(tools.get('list-widgets')!.config.inputSchema.shape),
        ).toEqual(['minSize', 'limit', 'offset'])
        for (const { config } of tools.values()) {
            expect(config.outputSchema).toBeDefined()
        }
    })

    it('takes a description override', () => {
        const kind = defineResourceKind(
            definition({
                name: 'gadget',
                plural: 'gadgets',
                segment: 'gadgets',
                prismaModels: [],
                toolDescriptions: { get: 'Get an gadget' },
            }),
        )
        expect(
            toolsOf(kind, servicesFor(kind, repo)).get('get-gadget')!.config
                .description,
        ).toBe('Get an gadget')
    })

    it('returns results as text and as structured content', async () => {
        const tools = toolsOf(widgets, services)
        const result = await tools
            .get('create-widget')!
            .handler({ name: 'Cog', size: 3 })
        expect(result.isError).toBeFalsy()
        expect(result.structuredContent).toMatchObject({
            id: 1,
            name: 'Cog',
            size: 3,
        })
        expect(JSON.parse(result.content[0].text)).toEqual(
            result.structuredContent,
        )
        // The output schema accepts what the resource carries beyond it.
        const output = tools.get('get-widget')!.config.outputSchema
        expect(output.safeParse(result.structuredContent).success).toBe(true)
    })

    it('lists under the plural name, with paging defaults', async () => {
        const tools = toolsOf(widgets, services)
        await repo.create({ name: 'a', size: 1 })
        await repo.create({ name: 'b', size: 5 })
        const all = await tools.get('list-widgets')!.handler({})
        expect(all.structuredContent).toMatchObject({
            total: 2,
            count: 2,
            limit: 50,
            offset: 0,
        })
        const page = await tools.get('list-widgets')!.handler({ limit: 1 })
        expect(page.structuredContent).toMatchObject({ total: 1, count: 2 })
        const big = await tools.get('list-widgets')!.handler({ minSize: 3 })
        expect(big.structuredContent.widgets.map((w: any) => w.name)).toEqual([
            'b',
        ])
    })

    it('updates by id and deletes with a message', async () => {
        const tools = toolsOf(widgets, services)
        const { id } = await repo.create({ name: 'a', size: 1 })
        const updated = await tools
            .get('update-widget')!
            .handler({ id, size: null })
        expect(updated.structuredContent).toEqual({
            id,
            name: 'a',
            extra: 'tolerated',
        })
        const deleted = await tools.get('delete-widget')!.handler({ id })
        expect(deleted.structuredContent).toMatchObject({
            message: 'Widget deleted successfully',
            widget: { id, name: 'a' },
        })
    })

    it('turns domain errors into error results', async () => {
        const tools = toolsOf(widgets, services)
        const missing = await tools.get('get-widget')!.handler({ id: 9 })
        expect(missing).toMatchObject({
            isError: true,
            content: [{ text: 'Error: Widget not found' }],
        })
        const invalid = await tools.get('create-widget')!.handler({ name: '' })
        expect(invalid.isError).toBe(true)
        expect(invalid.content[0].text).toMatch(/Invalid name/)
    })
})

// -- the REST routes ----------------------------------------------------------

function appFor(kind: ResourceKind, svc: Services) {
    const app = express()
    app.use(express.json())
    installServices(app, svc)
    registerZodRoutes(app, kind.routes)
    app.use((err: any, _req: any, res: any, _next: any) => {
        res.status(err.status ?? 500).json({ error: err.message })
    })
    return app
}

describe('defineResourceKind: REST routes', () => {
    const admin = { Authorization: 'Bearer t' }
    const read = (app: express.Application, path: string) =>
        request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)

    it('serves create, get, list, update and delete under /api/<segment>', async () => {
        const app = appFor(widgets, services)
        const created = await request(app)
            .post('/api/widgets')
            .set(admin)
            .send({ name: 'Cog', size: 3 })
        expect(created.status).toBe(201)
        const { id } = created.body

        const got = await read(app, `/api/widgets/${id}`)
        expect(got.status, JSON.stringify(got.body)).toBe(200)
        expect(got.body).toMatchObject({ id, name: 'Cog' })

        const listed = await read(app, '/api/widgets?minSize=2')
        expect(listed.body).toMatchObject({ total: 1, widgets: [{ id }] })

        const updated = await request(app)
            .put(`/api/widgets/${id}`)
            .set(admin)
            .send({ size: 4 })
        expect(updated.body).toMatchObject({ id, size: 4 })

        const deleted = await request(app)
            .delete(`/api/widgets/${id}`)
            .set(admin)
        expect(deleted.status).toBe(200)
        expect(deleted.body).toEqual({ success: true })
        expect((await read(app, `/api/widgets/${id}`)).status).toBe(404)
    })

    it('rejects unknown body fields by default (the derived bodies are strict)', async () => {
        const res = await request(appFor(widgets, services))
            .post('/api/widgets')
            .set(admin)
            .send({ name: 'Cog', colour: 'red' })
        expect(res.status).toBe(400)
    })

    it('maps domain errors to HTTP statuses', async () => {
        const app = appFor(widgets, services)
        const invalid = await request(app)
            .post('/api/widgets')
            .set(admin)
            .send({ name: '' })
        expect(invalid.status).toBe(400)

        await repo.create({ name: 'taken', size: null })
        const conflict = await request(app)
            .post('/api/widgets')
            .set(admin)
            .send({ name: 'taken' })
        expect(conflict.status).toBe(400)
        expect(conflict.body.error).toBe('Name already exists')

        const missing = await request(app)
            .put('/api/widgets/99')
            .set(admin)
            .send({})
        expect(missing.status).toBe(404)
        expect(missing.body.error).toBe('Widget not found')
    })

    it('answers 503, never an empty list, when the store is unavailable', async () => {
        const down: WidgetRepo = {
            ...repo,
            list: async () => {
                throw new UnavailableError('DATABASE_URL not configured')
            },
        }
        const res = await read(
            appFor(widgets, servicesFor(widgets, down)),
            '/api/widgets',
        )
        expect(res.status).toBe(503)
    })

    it('requires an admin token for writes', async () => {
        const { verifyAccessToken } = await import('../../src/auth/jwt')
        ;(verifyAccessToken as any).mockRejectedValueOnce(
            Object.assign(new Error('bad token'), { status: 401 }),
        )
        const res = await request(appFor(widgets, services))
            .post('/api/widgets')
            .set(admin)
            .send({ name: 'Cog' })
        expect(res.status).toBe(401)
    })
})

// -- registry metadata and the escape hatch ----------------------------------

describe('defineResourceKind: registry metadata', () => {
    it('names the audit entity and the Prisma models it owns', () => {
        expect(widgets.name).toBe('widget')
        expect(widgets.segment).toBe('widgets')
        expect(widgets.auditEntities).toEqual({ widgets: 'widget' })
        expect(widgets.prismaModels).toEqual(['widget'])
    })

    it('rejects a kind name that is not a plain lower-case word', () => {
        expect(() =>
            defineResourceKind(definition({ name: 'Sports Game' })),
        ).toThrow(/Invalid kind name/)
    })

    it('contributes additional resources through the same object', async () => {
        const teamRoute = defineRoute({
            method: 'get',
            path: '/api/teams',
            operationId: 'ListTeams',
            tags: ['Teams'],
            security: [],
            success: {
                status: 200,
                description: 'Teams',
                schema: z.object({ teams: z.array(z.string()) }),
            },
            handler: async () => ({ teams: ['Royals'] }),
        })
        const registerTeamTools = vi.fn()
        const sports = defineResourceKind(
            definition({
                name: 'sports-game',
                plural: 'sports-games',
                prismaModels: ['sportsGame'],
                additional: {
                    routes: [teamRoute],
                    registerTools: registerTeamTools,
                    auditEntities: { teams: 'team' },
                    prismaModels: ['team'],
                },
            }),
        )

        expect(sports.auditEntities).toEqual({
            'sports-games': 'sports-game',
            teams: 'team',
        })
        expect(sports.prismaModels).toEqual(['sportsGame', 'team'])

        const svc = servicesFor(sports, repo)
        const tools = toolsOf(sports, svc)
        expect(tools.has('list-sports-games')).toBe(true)
        expect(registerTeamTools).toHaveBeenCalledWith(expect.anything(), svc)

        const res = await request(appFor(sports, svc)).get('/api/teams')
        expect(res.body).toEqual({ teams: ['Royals'] })
    })

    it('refuses a registry where two kinds claim the same name, segment or model', () => {
        const other = (over: object) =>
            ({
                ...widgets,
                name: 'other',
                auditEntities: {},
                prismaModels: [],
                ...over,
            }) as unknown as ResourceKind
        expect(() => checkRegistry([widgets, other({})])).not.toThrow()
        expect(() => checkRegistry([widgets, widgets])).toThrow(/name "widget"/)
        expect(() =>
            checkRegistry([
                widgets,
                other({ auditEntities: { widgets: 'x' } }),
            ]),
        ).toThrow(/segment "widgets"/)
        expect(() =>
            checkRegistry([widgets, other({ prismaModels: ['widget'] })]),
        ).toThrow(/model "widget"/)
    })
})

// -- a fuller representation for get and list, and route docs (#230) --------

describe('defineResourceKind: detail representation', () => {
    const WidgetDetailSchema = z
        .object({
            id: z.number(),
            name: z.string(),
            size: z.number().optional(),
            parts: z.array(z.string()),
        })
        .openapi('WidgetDetail', { additionalProperties: false })

    const detailed = defineResourceKind(
        definition({
            name: 'sprocket',
            plural: 'sprockets',
            prismaModels: [],
            schemas: {
                ...definition().schemas,
                detail: WidgetDetailSchema,
            },
            toDetail: (w: Widget) => ({
                id: w.id,
                name: w.name,
                parts: ['cog'],
            }),
        }),
    )

    it('publishes the detail from get and list, the resource from writes', async () => {
        const svc = servicesFor(detailed, repo)
        const tools = toolsOf(detailed, svc)
        const created = await tools
            .get('create-sprocket')!
            .handler({ name: 'A' })
        expect(created.structuredContent).not.toHaveProperty('parts')

        const got = await tools.get('get-sprocket')!.handler({ id: 1 })
        expect(got.structuredContent).toMatchObject({ parts: ['cog'] })
        const output = tools.get('get-sprocket')!.config.outputSchema
        expect(output.safeParse(got.structuredContent).success).toBe(true)

        const listed = await tools.get('list-sprockets')!.handler({})
        expect(listed.structuredContent.sprockets).toEqual([
            { id: 1, name: 'A', parts: ['cog'] },
        ])

        const app = appFor(detailed, svc)
        const res = await request(app)
            .get('/api/sprockets/1')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body.parts).toEqual(['cog'])
    })

    it('refuses a detail schema without toDetail', () => {
        expect(() =>
            defineResourceKind(
                definition({
                    name: 'flange',
                    plural: 'flanges',
                    prismaModels: [],
                    schemas: {
                        ...definition().schemas,
                        detail: WidgetDetailSchema,
                    },
                }),
            ),
        ).toThrow(/schemas.detail needs toDetail/)
    })
})

describe('defineResourceKind: route docs', () => {
    defineResourceKind(
        definition({
            name: 'gizmo',
            plural: 'gizmos',
            prismaModels: [],
            http: {
                idDescription: 'Gizmo ID',
                docs: {
                    get: {
                        summary: 'Get a gizmo',
                        description: 'Get a gizmo by ID',
                        errors: { 400: 'Invalid gizmo ID' },
                    },
                    create: {
                        body: 'Gizmo data',
                        errors: { 401: 'Unauthorized' },
                    },
                },
            },
        }),
    )
    const spec = new OpenApiGeneratorV3(registry.definitions).generateDocument({
        openapi: '3.0.0',
        info: { title: 'test', version: '0' },
    })

    it("adds summaries, descriptions and statuses beside the factory's own", () => {
        const get = spec.paths['/api/gizmos/{id}'].get!
        expect(get.summary).toBe('Get a gizmo')
        expect(get.description).toBe('Get a gizmo by ID')
        expect(Object.keys(get.responses).sort()).toEqual(['200', '400', '404'])
        expect(get.parameters).toEqual([
            expect.objectContaining({ name: 'id', description: 'Gizmo ID' }),
        ])

        const create = spec.paths['/api/gizmos'].post!
        expect((create.requestBody as any).description).toBe('Gizmo data')
        expect(Object.keys(create.responses).sort()).toEqual(['201', '401'])
    })

    it('leaves an undocumented route as the factory writes it', () => {
        const remove = spec.paths['/api/gizmos/{id}'].delete!
        expect(remove.summary).toBeUndefined()
        expect(Object.keys(remove.responses).sort()).toEqual(['200', '404'])
    })
})
