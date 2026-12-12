import type { Application } from 'express'
import { kinds } from '../../kinds/index'
import { reviewRoutes } from '../../reviews/routes'
import { registerZodRoutes, type ZodRoute } from '../zod-route'

/**
 * Every route declared with the Zod-first helper (ADR 0010). Importing this
 * module registers them in the OpenAPI registry; `scripts/merge-zod-openapi.ts`
 * does exactly that to generate the spec.
 */
export const zodRoutes: ZodRoute[] = [
    ...kinds.flatMap((kind) => kind.routes),
    ...reviewRoutes,
]

/** Mount them. Call where TSOA's `RegisterRoutes(app)` is called. */
export function registerRoutes(app: Application): void {
    registerZodRoutes(app, zodRoutes)
}
