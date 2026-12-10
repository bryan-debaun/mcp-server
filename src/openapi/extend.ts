import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'

/**
 * Adds `.openapi(...)` to Zod schemas. Imported for its side effect by every
 * module that declares a schema destined for the OpenAPI document (ADR 0010);
 * the call is idempotent, so importing it from many places is fine.
 */
extendZodWithOpenApi(z)
