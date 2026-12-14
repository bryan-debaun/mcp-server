import type { Application } from 'express'
import { betRoutes } from '../../betting/routes'
import { catalogLookupRoutes } from '../../catalog-lookup/routes'
import { instagramRoutes } from '../../integrations/instagram/routes'
import { kinds } from '../../kinds/index'
import { oddsRoutes } from '../../odds/routes'
import { articleRoutes } from '../../publishing/articles/routes'
import { downloadRequestRoutes } from '../../publishing/download-requests/routes'
import { resumeRoutes } from '../../publishing/resume/routes'
import { reviewRoutes } from '../../reviews/routes'
import { registerZodRoutes, type ZodRoute } from '../zod-route'
import { spotifyRoutes } from './spotify'
import { spotifyAdminRoutes } from './spotify-admin'

/**
 * Every route declared with the Zod-first helper (ADR 0010). Importing this
 * module registers them in the OpenAPI registry; `scripts/merge-zod-openapi.ts`
 * does exactly that to generate the spec.
 */
export const zodRoutes: ZodRoute[] = [
    // Before the kinds', whose `/api/books/{id}` would claim "suggest".
    ...catalogLookupRoutes,
    ...kinds.flatMap((kind) => kind.routes),
    ...reviewRoutes,
    ...betRoutes,
    ...articleRoutes,
    ...resumeRoutes,
    ...downloadRequestRoutes,
    ...oddsRoutes,
    ...instagramRoutes,
    ...spotifyRoutes,
    ...spotifyAdminRoutes,
]

/** Mount them on the app, behind the middleware `createHttpApp` installs. */
export function registerRoutes(app: Application): void {
    registerZodRoutes(app, zodRoutes)
}
