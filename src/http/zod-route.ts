/**
 * Zod-first REST route helper (ADR 0010, #218).
 *
 * A route is declared once with Zod schemas. That single declaration
 *   - registers the path in the OpenAPI registry (the spec is generated from it),
 *   - authenticates the caller through `authentication.ts`,
 *   - validates `params` / `query` / `body`, failing with `400 { error }`,
 *   - runs the handler and sends its result, and
 *   - outside production, checks the result against the declared response schema.
 *
 * It replaces a TSOA controller method: validation and security behave as TSOA's
 * generated route did (authenticate first, then validate; first matching
 * alternative wins; the most recent failure is what the caller sees).
 */
import type { Application, Request, RequestHandler } from 'express'
import { z } from 'zod'
import { config } from '../config'
import { logger } from '../logger'
import { registry } from '../openapi/registry'
import { expressAuthentication } from './authentication'
import { httpError } from './http-error'
import { toHttpError } from './services'

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete'

/**
 * One acceptable way to authenticate: every scheme named must pass (AND), with
 * its scopes. A route's `security` lists alternatives, any one of which suffices
 * (OR) - the same semantics as an OpenAPI security requirement array.
 */
export type SecurityRequirement = Partial<Record<'api_key' | 'jwt', string[]>>

type Schema = z.ZodType
type ObjectSchema = z.ZodObject<any>
type Out<S> = S extends z.ZodType ? z.output<S> : undefined

export interface RouteContext<P, Q, B> {
    req: Request
    params: P
    query: Q
    body: B
}

export interface RouteDefinition<
    P extends ObjectSchema | undefined,
    Q extends ObjectSchema | undefined,
    B extends Schema | undefined,
    R extends Schema,
> {
    method: Method
    /** OpenAPI-style path, e.g. `/api/books/{id}`. */
    path: string
    operationId: string
    /** Optional: a route moved from TSOA keeps the docs it had, which may be none. */
    summary?: string
    description?: string
    tags: string[]
    security: SecurityRequirement[]
    params?: P
    query?: Q
    body?: { schema: NonNullable<B>; description?: string }
    /** The success response. `schema` also validates what the handler returns. */
    success: { status: number; description: string; schema: R }
    /** Documented non-success statuses (description only), e.g. `{ 404: 'Book not found' }`. */
    errors?: Record<number, string>
    handler: (ctx: RouteContext<Out<P>, Out<Q>, Out<B>>) => Promise<z.input<R>>
}

export interface ZodRoute {
    method: Method
    /** Express-style path, e.g. `/api/books/:id`. */
    expressPath: string
    handler: RequestHandler
}

/**
 * Declare a route: registers it in the OpenAPI registry and returns the Express
 * handler for `registerZodRoutes` to mount.
 */
export function defineRoute<
    P extends ObjectSchema | undefined = undefined,
    Q extends ObjectSchema | undefined = undefined,
    B extends Schema | undefined = undefined,
    R extends Schema = Schema,
>(def: RouteDefinition<P, Q, B, R>): ZodRoute {
    registry.registerPath({
        method: def.method,
        path: def.path,
        operationId: def.operationId,
        ...(def.summary !== undefined && { summary: def.summary }),
        ...(def.description !== undefined && {
            description: def.description,
        }),
        tags: def.tags,
        security: def.security.map((s) => ({ ...s })),
        request: {
            ...(def.params ? { params: def.params } : {}),
            ...(def.query ? { query: def.query } : {}),
            ...(def.body
                ? {
                      body: {
                          ...(def.body.description !== undefined && {
                              description: def.body.description,
                          }),
                          required: true,
                          content: {
                              'application/json': { schema: def.body.schema },
                          },
                      },
                  }
                : {}),
        },
        responses: {
            [def.success.status]: {
                description: def.success.description,
                content: { 'application/json': { schema: def.success.schema } },
            },
            ...Object.fromEntries(
                Object.entries(def.errors ?? {}).map(
                    ([status, description]) => [status, { description }],
                ),
            ),
        },
    })

    const handler: RequestHandler = async (req, res, next) => {
        try {
            await authenticate(req, def.security)

            const params = parse('params', def.params, req.params)
            const query = parse('query', def.query, req.query)
            // Express 5's body parser leaves `req.body` undefined when there
            // is no JSON body; Express 4's set `{}`. Keep the old meaning, so
            // an empty request to an all-optional body still validates.
            const body = parse('body', def.body?.schema, req.body ?? {})

            const result = await def.handler({
                req,
                params: params as Out<P>,
                query: query as Out<Q>,
                body: body as Out<B>,
            })

            checkResponse(def, result)
            res.status(def.success.status).json(result)
        } catch (err) {
            // Domain errors (#228) become their HTTP status here, once.
            next(toHttpError(err))
        }
    }

    return {
        method: def.method,
        expressPath: def.path.replace(/\{(\w+)\}/g, ':$1'),
        handler,
    }
}

/** Mount routes on the app. */
export function registerZodRoutes(app: Application, routes: ZodRoute[]): void {
    for (const route of routes) {
        app[route.method](route.expressPath, route.handler)
    }
}

// ---------------------------------------------------------------------------
// Security
// ---------------------------------------------------------------------------

/**
 * Run the route's security requirements through `expressAuthentication`, the way
 * TSOA's generated `authenticateMiddleware` does: schemes within one requirement
 * must all pass, any one requirement passing is enough, and when none pass the
 * most recent failure is thrown (status defaulting to 401). The resolved user is
 * stored on `req.user`.
 */
async function authenticate(
    req: Request,
    security: SecurityRequirement[],
): Promise<void> {
    if (security.length === 0) return

    const failed: any[] = []
    const recordAndRethrow = (error: any): never => {
        failed.push(error)
        throw error
    }

    const attempts = security.map((requirement) => {
        const names = Object.keys(requirement) as Array<'api_key' | 'jwt'>
        const attempt = (name: 'api_key' | 'jwt') =>
            expressAuthentication(req, name, requirement[name]).catch(
                recordAndRethrow,
            )
        return names.length > 1
            ? Promise.all(names.map(attempt)).then((users) => users[0])
            : attempt(names[0])
    })

    try {
        ;(req as any).user = await Promise.any(attempts)
    } catch (aggregate) {
        const error = failed.pop() ?? aggregate
        ;(error as any).status = (error as any).status || 401
        throw error
    }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Path and query values arrive as strings. Where the schema declares a number,
 * convert before validating, so the schema itself stays a plain `z.number()` -
 * the same schema the MCP tool uses and the spec describes. Anything that is not
 * a clean number is left as-is and fails validation.
 */
function coerceNumbers(schema: ObjectSchema, raw: unknown): unknown {
    if (!raw || typeof raw !== 'object') return raw
    const out: Record<string, unknown> = { ...(raw as object) }
    for (const [key, field] of Object.entries(schema.shape)) {
        const value = out[key]
        if (typeof value !== 'string' || value.trim() === '') continue
        if (unwrap(field as Schema) instanceof z.ZodNumber) {
            const n = Number(value)
            if (Number.isFinite(n)) out[key] = n
        }
    }
    return out
}

function unwrap(schema: Schema): Schema {
    let current: any = schema
    while (
        current instanceof z.ZodOptional ||
        current instanceof z.ZodNullable ||
        current instanceof z.ZodDefault
    ) {
        current = current.unwrap()
    }
    return current
}

function parse(
    location: 'params' | 'query' | 'body',
    schema: Schema | undefined,
    raw: unknown,
): unknown {
    if (!schema) return undefined
    const input =
        location !== 'body' && schema instanceof z.ZodObject
            ? coerceNumbers(schema, raw)
            : raw
    const result = schema.safeParse(input)
    if (result.success) return result.data
    throw httpError(
        400,
        `Validation failed: ${describeIssues(location, result.error)}`,
    )
}

function describeIssues(location: string, error: z.ZodError): string {
    return error.issues
        .map((issue) => {
            const path = [location, ...issue.path].join('.')
            return `${path}: ${issue.message}`
        })
        .join('; ')
}

/**
 * Outside production, check that the handler's result matches the schema the
 * spec publishes. A mismatch is always logged; under test it also fails the
 * request (500) so drift between the tools and the contract cannot pass CI.
 */
function checkResponse(
    def: { method: Method; path: string; success: { schema: Schema } },
    result: unknown,
): void {
    if (config.isProduction) return
    const parsed = def.success.schema.safeParse(result)
    if (parsed.success) return
    const detail = describeIssues('response', parsed.error)
    logger.error(
        `response for ${def.method.toUpperCase()} ${def.path} does not match its schema: ${detail}`,
    )
    if (config.isTest) {
        throw httpError(500, `Response failed schema validation: ${detail}`)
    }
}
