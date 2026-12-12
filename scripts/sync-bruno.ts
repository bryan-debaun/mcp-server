/**
 * Generate the Bruno API collection from the OpenAPI spec, with Bruno's own
 * `bru import openapi` (#8, #231). Nothing under `tools/bruno/` is written by
 * hand except `environments/` and `Ops/`: a route added in code reaches the
 * collection on the next run, and CI regenerates it and fails on any diff,
 * as it does for the spec.
 *
 *   pnpm run bruno:sync      # build:spec, then this
 *   pnpm run bruno:generate  # this alone, from the committed spec
 */
import { execSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

// Relative paths only: `bru import` parses a source containing a Windows drive
// letter ("C:\\...") as a URL ("Unsupported protocol c:"), so we pass paths
// relative to cwd and stage the temp output inside the project tree.
const SPEC_REL = 'openapi/openapi.json'
const TMP_REL = 'tools/.bruno-sync-tmp'
const COLLECTION_NAME = 'MCP Server API'
const OUT = path.join(ROOT, 'tools', 'bruno')
const TMP = path.join(ROOT, TMP_REL)

// Folders authored by hand that must survive a regeneration.
const PRESERVE = new Set(['environments', 'Ops'])

/**
 * Where `bru import` put the collection. Bruno has written it both flat into
 * `--output` and nested under a `<collection name>/` folder, depending on the
 * version and on whether `--output` existed; take whichever holds
 * `bruno.json`.
 */
function collectionRoot(dir: string): string {
    if (existsSync(path.join(dir, 'bruno.json'))) return dir
    const nested = path.join(dir, COLLECTION_NAME)
    if (existsSync(path.join(nested, 'bruno.json'))) return nested
    throw new Error(`bru import wrote no collection under ${dir}`)
}

if (!existsSync(path.join(ROOT, SPEC_REL))) {
    console.error(
        `OpenAPI spec not found at ${SPEC_REL}. Run \`pnpm run build:spec\` first.`,
    )
    process.exit(1)
}

rmSync(TMP, { recursive: true, force: true })
try {
    // Bruno's official OpenAPI importer → .bru files grouped by tag.
    const cmd = [
        'pnpm exec bru import openapi',
        `--source ${SPEC_REL}`,
        `--output ${TMP_REL}`,
        `--collection-name "${COLLECTION_NAME}"`,
        '--collection-format bru',
        '--group-by tags',
    ].join(' ')
    execSync(cmd, { stdio: 'inherit' })
    const generated = collectionRoot(TMP)

    // We keep our own environments under environments/: drop the bare one.
    rmSync(path.join(generated, 'environments'), {
        recursive: true,
        force: true,
    })
    const entries = readdirSync(generated)
    const folders = entries.filter((e) =>
        statSync(path.join(generated, e)).isDirectory(),
    )
    if (folders.length === 0) {
        throw new Error('bru import produced no request folders')
    }

    // Replace previously generated content, preserving hand-authored folders.
    for (const entry of readdirSync(OUT)) {
        if (PRESERVE.has(entry)) continue
        rmSync(path.join(OUT, entry), { recursive: true, force: true })
    }
    for (const entry of entries) {
        cpSync(path.join(generated, entry), path.join(OUT, entry), {
            recursive: true,
        })
    }

    console.log(
        `Bruno collection generated from ${SPEC_REL}: ${folders.length} folders`,
    )
} finally {
    rmSync(TMP, { recursive: true, force: true })
}
