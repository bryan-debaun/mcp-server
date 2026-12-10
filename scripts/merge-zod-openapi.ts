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
 * Two adjustments keep the published contract identical to what TSOA wrote for
 * the same shapes (the oasdiff gate in CI would otherwise flag them):
 *   - a `number` schema without a `format` becomes `format: double` (TSOA writes
 *     every TypeScript number that way; `.int()` still yields `integer`);
 *   - a parameter's description is not repeated inside its `schema`.
 */
import { OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi'
import { zodRoutes } from '../src/http/routes/index.js'
import { registry } from '../src/openapi/registry.js'

const specPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '../openapi/openapi.json',
)

type Json = any

function normalize(node: Json): void {
    if (Array.isArray(node)) {
        node.forEach(normalize)
        return
    }
    if (!node || typeof node !== 'object') return
    if (node.type === 'number' && node.format === undefined) {
        node.format = 'double'
    }
    for (const value of Object.values(node)) normalize(value)
}

function dedupeParameterDescriptions(paths: Json): void {
    for (const item of Object.values<Json>(paths)) {
        for (const op of Object.values<Json>(item)) {
            for (const param of op?.parameters ?? []) {
                if (
                    param.schema &&
                    param.schema.description === param.description
                ) {
                    delete param.schema.description
                }
            }
        }
    }
}

function main(): void {
    // Importing the routes (above) registered them; make that explicit.
    if (zodRoutes.length === 0) throw new Error('no Zod routes registered')

    const raw = readFileSync(specPath, 'utf8')
    const spec: Json = JSON.parse(raw)

    const generated: Json = new OpenApiGeneratorV3(
        registry.definitions,
    ).generateDocument({
        openapi: '3.0.0',
        info: { title: spec.info.title, version: spec.info.version },
    })
    normalize(generated)
    dedupeParameterDescriptions(generated.paths)

    for (const [path, item] of Object.entries<Json>(generated.paths)) {
        for (const method of Object.keys(item)) {
            if (spec.paths[path]?.[method]) {
                throw new Error(
                    `${method.toUpperCase()} ${path} is declared by both TSOA and a Zod route`,
                )
            }
        }
        spec.paths[path] = { ...spec.paths[path], ...item }
    }

    spec.components.schemas ??= {}
    for (const [name, schema] of Object.entries<Json>(
        generated.components?.schemas ?? {},
    )) {
        const existing = spec.components.schemas[name]
        if (existing && JSON.stringify(existing) !== JSON.stringify(schema)) {
            throw new Error(
                `component schema ${name} differs between TSOA and the Zod declaration`,
            )
        }
        spec.components.schemas[name] = schema
    }

    // TSOA indents with tabs and ends the file without a newline.
    const indent = raw.startsWith('{\n\t') ? '\t' : 4
    writeFileSync(specPath, JSON.stringify(spec, null, indent), 'utf8')
    console.log(
        `✓ Merged ${zodRoutes.length} Zod route(s) into openapi/openapi.json`,
    )
}

main()
