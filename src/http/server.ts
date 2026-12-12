import cors from 'cors'
import express from 'express'
import { createServices, type Services } from '../composition'
import { config } from '../config'
import { initPrisma } from '../db/index'
import { logger } from '../logger'
import { registerHealthRoute } from './health-route'
import {
    httpRequestDurationSeconds,
    httpRequestsTotal,
    registerMetricsRoute,
} from './metrics-route'
import { auditAdminCatalogMutations } from './middleware/audit'
import { dbContextMiddleware } from './middleware/db-context'
import { registerPlaybackRoute } from './playback-route'
import { registerProtectedResourceMetadata } from './protected-resource-metadata'
import { registerRoutes } from './routes/index'
import { installServices } from './services'
import { registerSwaggerRoute } from './swagger-route'
import { applyTrustProxy } from './trust-proxy'
import { RegisterRoutes } from './tsoa-routes'

export interface HttpAppOptions {
    /**
     * The use cases the routes call. Defaults to production wiring (Prisma);
     * tests pass in-memory adapters through `createServices(...)` (#228).
     */
    services?: Services
}

export async function createHttpApp(
    options: HttpAppOptions = {},
): Promise<express.Application> {
    // Backwards-compatible: keep existing behavior when callers expect Prisma initialized
    // before the app is returned.
    await initPrisma()
    const app = express()
    installServices(app, options.services ?? createServices())
    applyTrustProxy(app)
    app.use(cors())
    app.use(express.json())
    // Opens the per-request DB identity scope. Must precede every auth gate —
    // they fill it in, they do not create it.
    app.use(dbContextMiddleware)

    // Diagnostic request logging to help debug hosting/proxy issues
    app.use((req, res, next) => {
        try {
            logger.debug('incoming request', {
                method: req.method,
                path: req.path,
                authPresent: !!req.headers.authorization,
            })
        } catch {
            /* noop */
        }
        next()
    })

    // HTTP instrumentation middleware
    app.use((req, res, next) => {
        const end = httpRequestDurationSeconds.startTimer()
        res.on('finish', () => {
            const labels = {
                method: req.method,
                path: req.path,
                status: String(res.statusCode),
            }
            httpRequestsTotal.inc(labels)
            end(labels)
        })
        next()
    })

    registerHealthRoute(app)
    // RFC 9728 discovery (#152). Registered here, before `mcpAuthMiddleware` is
    // installed by `registerDbDependentRoutes`, so the document describing how to
    // authenticate is not itself behind the gate it describes.
    registerProtectedResourceMetadata(app)
    registerPlaybackRoute(app)
    registerMetricsRoute(app)
    // Book/author catalog routes are served by the TSOA controllers (RegisterRoutes below)
    // Spotify read-only endpoints (require MCP API key when MCP_API_KEY set)
    try {
        const mod = await import('./spotify-route')
        mod.registerSpotifyRoute(app)
        logger.info('registered Spotify HTTP routes at /api/spotify/*')
    } catch (e) {
        logger.error('failed to register spotify-route', e)
    }
    // Audit admin catalog mutations (one place; logs successful writes) — #37
    app.use(auditAdminCatalogMutations)
    // Register tsoa-generated routes
    RegisterRoutes(app)
    // Zod-first routes (ADR 0010) sit right beside them, behind the same middleware
    registerRoutes(app)

    // Register Swagger UI documentation
    registerSwaggerRoute(app)

    // Global JSON error handler — ensure API routes always return structured JSON
    app.use(
        (
            err: any,
            _req: express.Request,
            res: express.Response,
            _next: any,
        ) => {
            try {
                logger.error('unhandled error', err)
            } catch {
                /* noop */
            }
            const status =
                res.statusCode && res.statusCode >= 400
                    ? res.statusCode
                    : err?.status || 500
            // Client errors (4xx) carry caller-facing messages (e.g. auth rejections,
            // validation) and are safe to expose; server errors (5xx) are masked in
            // production to avoid leaking internals.
            const isClientError = status >= 400 && status < 500
            const message = isClientError
                ? (err?.message ?? 'error')
                : config.isProduction
                  ? 'internal error'
                  : (err?.message ?? 'internal error')
            res.status(status).json({ error: message })
        },
    )

    // MCP HTTP transport (HTTP Stream + SSE fallback)
    try {
        const mod = await import('./mcp-http')
        try {
            mod.registerMcpHttp(app)
            logger.info(
                'registered MCP HTTP transport (routes mounted at /mcp)',
            )
            try {
                const routes = (app as any)._router?.stack
                    ?.filter((l: any) => l.route)
                    .map((l: any) => ({
                        path: l.route.path,
                        methods: l.route.methods,
                    }))
                logger.debug('registered routes:', JSON.stringify(routes))
            } catch (e) {
                logger.error('failed to enumerate routes', e)
            }
        } catch (err) {
            logger.error('failed to register MCP HTTP transport', err)
        }
    } catch (err) {
        logger.error('failed to import MCP HTTP transport', err)
    }

    // Basic 404 handler
    app.use((_req, res) => res.status(404).json({ error: 'not found' }))

    return app
}

// New helper: create a minimal app that can listen early and expose liveness/readiness
export function createBasicApp(): express.Application {
    const app = express()
    applyTrustProxy(app)
    app.use(cors())
    app.use(express.json())
    // Opens the per-request DB identity scope. Must precede every auth gate —
    // they fill it in, they do not create it.
    app.use(dbContextMiddleware)

    // Diagnostic request logging to help debug hosting/proxy issues
    app.use((req, res, next) => {
        try {
            logger.debug('incoming request', {
                method: req.method,
                path: req.path,
                authPresent: !!req.headers.authorization,
            })
        } catch {
            /* noop */
        }
        next()
    })

    // HTTP instrumentation middleware
    app.use((req, res, next) => {
        const end = httpRequestDurationSeconds.startTimer()
        res.on('finish', () => {
            const labels = {
                method: req.method,
                path: req.path,
                status: String(res.statusCode),
            }
            httpRequestsTotal.inc(labels)
            end(labels)
        })
        next()
    })

    // Minimal publicly safe routes (liveness, readiness, playback, metrics)
    registerHealthRoute(app)
    // RFC 9728 discovery (#152). Registered here, before `mcpAuthMiddleware` is
    // installed by `registerDbDependentRoutes`, so the document describing how to
    // authenticate is not itself behind the gate it describes.
    registerProtectedResourceMetadata(app)
    registerPlaybackRoute(app)
    registerMetricsRoute(app)

    // Do NOT register the final 404 handler here - it must be registered *after*
    // DB-dependent routes so that routes added later are reachable. The 404 handler
    // is registered by `createHttpApp` (backwards-compatible caller) or by
    // `registerDbDependentRoutes` when DB-dependent registration completes.

    return app
}

// Helper to register DB-dependent routes and optional extras after DB init
import { mcpAuthMiddleware } from './middleware/mcp-auth'
export async function registerDbDependentRoutes(app: any) {
    // The use cases the Zod-first routes call (#228).
    installServices(app, createServices())

    // Install MCP API key middleware to protect DB-dependent routes when `MCP_API_KEY` is set
    app.use(mcpAuthMiddleware)

    // Book/author catalog routes are served by the TSOA controllers (RegisterRoutes below)

    // Spotify read-only endpoints (require MCP API key when MCP_API_KEY set)
    try {
        const mod = await import('./spotify-route')
        mod.registerSpotifyRoute(app)
        logger.info('registered Spotify HTTP routes at /api/spotify/*')
    } catch (e) {
        logger.error('failed to register spotify-route', e)
    }

    // Audit admin catalog mutations (one place; logs successful writes) — #37
    app.use(auditAdminCatalogMutations)

    // Register tsoa-generated routes
    RegisterRoutes(app)
    // Zod-first routes (ADR 0010) sit right beside them, behind the same middleware
    registerRoutes(app)

    // Register Swagger UI documentation
    registerSwaggerRoute(app)

    // Global JSON error handler — ensure API routes always return structured JSON
    app.use(
        (
            err: any,
            _req: express.Request,
            res: express.Response,
            _next: any,
        ) => {
            try {
                logger.error('unhandled error', err)
            } catch {
                /* noop */
            }
            const status =
                res.statusCode && res.statusCode >= 400
                    ? res.statusCode
                    : err?.status || 500
            // Client errors (4xx) carry caller-facing messages (e.g. auth rejections,
            // validation) and are safe to expose; server errors (5xx) are masked in
            // production to avoid leaking internals.
            const isClientError = status >= 400 && status < 500
            const message = isClientError
                ? (err?.message ?? 'error')
                : config.isProduction
                  ? 'internal error'
                  : (err?.message ?? 'internal error')
            res.status(status).json({ error: message })
        },
    )

    // Basic 404 handler (must be registered after all other routes so it doesn't
    // intercept later-registered DB-dependent routes)
    app.use((_req: any, res: any) =>
        res.status(404).json({ error: 'not found' }),
    )
}

import { WebSocketServer } from 'ws'
import { WsServerTransport } from './mcp-ws'

export async function startHttpServer(
    port: number,
    host?: string,
    opts?: { earlyStart?: boolean },
): Promise<import('http').Server> {
    const app = createBasicApp()

    return new Promise((resolve) => {
        const bindHost = host ?? config.server.host
        const server = app.listen(port, bindHost, async () => {
            logger.info(`HTTP server listening on ${bindHost}:${port}`)

            // Attach WebSocket server for MCP remote transport when enabled via MCP_API_KEY
            const mcpKey = config.security.mcpApiKey
            if (mcpKey) {
                const wss = new WebSocketServer({ server, path: '/mcp/ws' })
                wss.on('connection', (ws, req) => {
                    try {
                        const auth = (
                            req.headers.authorization || ''
                        ).toString()
                        if (auth !== `Bearer ${mcpKey}`) {
                            ws.close(1008, 'unauthorized')
                            logger.error(
                                'mcp ws: unauthorized connection attempt',
                            )
                            return
                        }

                        const transport = new WsServerTransport(ws as any)
                        // We will import the MCP server lazily so this module doesn't need a direct dependency cycle
                        import('../server')
                            .then((mod) => {
                                // create a temporary server instance for this connection
                                const serverInstance = mod.createServer()
                                serverInstance
                                    .connect(transport)
                                    .catch((err) =>
                                        logger.error(
                                            'mcp ws connect failed',
                                            err,
                                        ),
                                    )
                            })
                            .catch((err) =>
                                logger.error(
                                    'failed to load MCP server for ws connection',
                                    err,
                                ),
                            )
                    } catch (err) {
                        logger.error('error handling mcp ws connection', err)
                        ws.close(1011, 'internal error')
                    }
                })
                logger.info('MCP WebSocket endpoint enabled at /mcp/ws')
            }

            const early = opts?.earlyStart === true || config.server.earlyStart

            // Register MCP HTTP transport immediately — no DB dependency at route-registration
            // time. Tool handlers that need Prisma will lazily call initPrisma themselves.
            try {
                const mod = await import('./mcp-http')
                mod.registerMcpHttp(app)
                logger.info(
                    'registered MCP HTTP transport (routes mounted at /mcp)',
                )
            } catch (err) {
                logger.error('failed to register MCP HTTP transport', err)
            }

            // Initialize Prisma and register DB-dependent routes.
            // If `early` is true, do this in the background and resolve immediately.
            // Otherwise, await completion before resolving so callers (tests/consumers)
            // get a fully-initialized app.
            const initAndRegister = async () => {
                try {
                    logger.info('Starting DB initialization')
                    await initPrisma()
                    try {
                        await registerDbDependentRoutes(app)
                    } catch (err) {
                        logger.error(
                            'Error registering DB-dependent routes',
                            err,
                        )
                    }

                    // Mark readiness so readiness probes return success
                    try {
                        const { setReady } = await import('./readiness')
                        setReady(true)
                    } catch (err) {
                        logger.error('failed to set readiness flag', err)
                    }

                    logger.info('DB initialized; app ready')
                } catch (err) {
                    logger.error('DB initialization failed', err)
                    throw err
                }
            }

            if (early) {
                // Run init in background and return immediately
                initAndRegister().catch(() => {
                    /* logged above */
                })
                resolve(server)
            } else {
                // Wait for full init before returning
                initAndRegister()
                    .then(() => resolve(server))
                    .catch(() => resolve(server))
            }
        })
    })
}
