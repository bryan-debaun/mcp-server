import { defineConfig } from 'tsdown'

// Compiles the server for `node dist/index.js`. TypeScript only type-checks
// (`tsc` runs with noEmit); this is what turns `import './foo'` into runnable
// ESM. See issue #225.
const shared = {
    platform: 'node',
    format: 'esm',
    // `.js`, not `.mjs`: package.json is `"type": "module"`, and the start
    // command, the Dockerfile and `prisma:seed` all name `.js` files.
    fixedExtension: false,
    dts: false,
    sourcemap: true,
} as const

export default defineConfig([
    {
        ...shared,
        // Mirror src/ into dist/ module for module rather than bundling.
        // src/http/swagger-route.ts finds openapi/openapi.json relative to its
        // own compiled location, so dist/http/ must stay where it is.
        entry: ['src/index.ts'],
        unbundle: true,
        root: 'src',
        outDir: 'dist',
        clean: true,
    },
    {
        ...shared,
        // One self-contained file: the Docker image runs `node dist/seed.js`.
        entry: { seed: 'prisma/seed.ts' },
        outDir: 'dist',
        // The first build just filled dist/; don't wipe it.
        clean: false,
    },
])
