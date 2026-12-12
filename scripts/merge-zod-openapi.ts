#!/usr/bin/env tsx
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
/**
 * Merge the Zod-declared routes (src/http/routes) into openapi/openapi.json.
 *
 * `tsoa spec-and-routes` writes the spec for the controllers that have not been
 * migrated yet (ADR 0010); this adds the paths and component schemas generated
 * from the Zod route declarations, so the committed document stays one file.
 *
 * Output is deterministic (TSOA's content first, in its order, then the Zod
 * entries in declaration order), so the CI drift gate stays clean across runs.
 *
 * Three adjustments keep the published contract identical to what TSOA wrote for
 * the same shapes (the oasdiff gate in CI would otherwise flag them):
 *   - a `number` schema without a `format` becomes `format: double` (TSOA writes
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

function main(): void {
    // Importing the routes (above) registered them; make that explicit.
    if (zodRoutes.length === 0) throw new Error('no Zod routes registered')

    const raw = readFileSync(specPath, 'utf8')
    const spec = JSON.parse(raw) as OpenAPIObject

    const generated = new OpenApiGeneratorV3(
        registry.definitions,
    ).generateDocument({
        openapi: '3.0.0',
        info: { title: spec.info.title, version: spec.info.version },
    })
    normalize(generated)
    dedupeParameterDescriptions(generated.paths)

    for (const { path, method } of operations(generated.paths)) {
        if (spec.paths[path]?.[method]) {
            throw new Error(
                `${method.toUpperCase()} ${path} is declared by both TSOA and a Zod route`,
            )
        }
    }
    for (const [path, item] of Object.entries(generated.paths)) {
        spec.paths[path] = { ...spec.paths[path], ...item }
    }

    spec.components ??= {}
    const schemas = (spec.components.schemas ??= {})
    for (const [name, schema] of Object.entries(
        generated.components?.schemas ?? {},
    )) {
        const existing = schemas[name]
        if (existing && JSON.stringify(existing) !== JSON.stringify(schema)) {
            throw new Error(
                `component schema ${name} differs between TSOA and the Zod declaration`,
            )
        }
        schemas[name] = schema
    }

    // TSOA indents with tabs and ends the file without a newline.
    const indent = raw.startsWith('{\n\t') ? '\t' : 4
    writeFileSync(specPath, JSON.stringify(spec, null, indent), 'utf8')
    console.log(
        `✓ Merged ${zodRoutes.length} Zod route(s) into openapi/openapi.json`,
    )
}

main()
