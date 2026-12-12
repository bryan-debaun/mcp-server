import type { Application } from 'express'
import { registerZodRoutes, type ZodRoute } from '../zod-route.js'
import { booksRoutes } from './books.js'

/**
 * Every route declared with the Zod-first helper (ADR 0010). Importing this
 * module registers them in the OpenAPI registry; `scripts/merge-zod-openapi.ts`
 * does exactly that to generate the spec.
 */
export const zodRoutes: ZodRoute[] = [...booksRoutes]

/** Mount them. Call where TSOA's `RegisterRoutes(app)` is called. */
export function registerRoutes(app: Application): void {
    registerZodRoutes(app, zodRoutes)
}
