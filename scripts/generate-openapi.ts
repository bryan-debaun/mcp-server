#!/usr/bin/env tsx
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
/**
 * Generate openapi/openapi.json from the Zod-declared routes (ADR 0010).
 *
 * Every REST route is declared with the Zod route helper, so the registry holds
 * the whole contract: this adds the document's header and security schemes and
 * writes it. Output is deterministic (paths and components in declaration
 * order), so the CI drift gate stays clean across runs.
 *
 * Three adjustments keep the contract as TSOA published it before it was
 * retired (#219); the oasdiff gate in CI would otherwise flag them:
 *   - a `number` schema without a `format` becomes `format: double` (TSOA wrote
 *     every TypeScript number that way; `.int()` still yields `integer`);
 *   - a nullable reference, which Zod writes `anyOf: [$ref, { nullable: true }]`,
 *     becomes TSOA's `allOf: [$ref], nullable: true` (the same meaning);
 *   - a parameter's description is not repeated inside its `schema`.
 */
import { OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi'
import {
    isReferenceObject,
    type OpenAPIObject,
    type PathsObject,
    type SchemaObject,
    type SecuritySchemeObject,
} from 'openapi3-ts/oas30'
import { zodRoutes } from '../src/http/routes/index'
import { operations } from '../src/openapi/operations'
import { registry } from '../src/openapi/registry'

const specPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '../openapi/openapi.json',
)

/** Walks the whole tree on purpose: a `number` schema can sit at any depth. */
function normalize(node: unknown): void {
    if (Array.isArray(node)) {
        node.forEach(normalize)
        return
    }
    if (!node || typeof node !== 'object') return
    const schema = node as SchemaObject
    if (schema.type === 'number' && schema.format === undefined) {
        schema.format = 'double'
    }
    const anyOf = schema.anyOf
    if (
        anyOf?.length === 2 &&
        isReferenceObject(anyOf[0]) &&
        !isReferenceObject(anyOf[1]) &&
        Object.keys(anyOf[1]).length === 1 &&
        anyOf[1].nullable === true
    ) {
        delete schema.anyOf
        schema.allOf = [anyOf[0]]
        schema.nullable = true
    }
    for (const value of Object.values(node)) normalize(value)
}

function dedupeParameterDescriptions(paths: PathsObject): void {
    for (const { operation } of operations(paths)) {
        for (const param of operation.parameters ?? []) {
            if (isReferenceObject(param) || !param.schema) continue
            if (isReferenceObject(param.schema)) continue
            if (param.schema.description === param.description) {
                delete param.schema.description
            }
        }
    }
}

/** The document's header, as `tsoa.json` configured it. */
const INFO = {
    title: 'MCP Server API',
    version: '0.1.0',
    description:
        'REST API for MCP Server with books, authors, ratings, and admin operations',
    license: { name: 'MIT' },
    contact: { name: 'Bryan DeBaun', email: 'bryan@debaun.dev' },
}

const SECURITY_SCHEMES: Record<string, SecuritySchemeObject> = {
    jwt: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    api_key: {
        type: 'apiKey',
        name: 'X-Mcp-Api-Key',
        in: 'header',
        description:
            "MCP gateway key. Required on DB-backed routes when MCP_API_KEY is configured. May also be presented as 'Authorization: Bearer <MCP_API_KEY>' by pure MCP clients.",
    },
}

function main(): void {
    // Importing the routes (above) registered them; make that explicit.
    if (zodRoutes.length === 0) throw new Error('no Zod routes registered')

    const spec: OpenAPIObject = new OpenApiGeneratorV3(
        registry.definitions,
    ).generateDocument({
        openapi: '3.0.0',
        info: INFO,
        servers: [{ url: '/' }],
    })
    normalize(spec)
    dedupeParameterDescriptions(spec.paths)
    spec.components = {
        ...spec.components,
        securitySchemes: SECURITY_SCHEMES,
    }

    // Tabs and no final newline, as TSOA wrote it, so the history stays readable.
    writeFileSync(specPath, JSON.stringify(spec, null, '\t'), 'utf8')
    console.log(
        `✓ Generated openapi/openapi.json from ${zodRoutes.length} Zod route(s)`,
    )
}

main()
