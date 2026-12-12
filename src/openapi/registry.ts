import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import './extend.js'

/**
 * The one registry every Zod-declared REST route adds itself to (ADR 0010).
 * `scripts/merge-zod-openapi.ts` reads it to generate the paths and components that
 * are merged into `openapi/openapi.json`.
 */
export const registry = new OpenAPIRegistry()
