import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it, vi } from 'vitest'

// Force the DB-less stub path regardless of the local .env.local DATABASE_URL.
// The rest of the config is real: the kind registry's modules read it on import.
vi.mock('../../src/config', async (importOriginal) => {
    const actual = (await importOriginal()) as typeof import('../../src/config')
    const { config } = actual
    return {
        ...actual,
        config: { ...config, database: { ...config.database, url: undefined } },
    }
})

describe('Prisma stub coverage', () => {
    it('every schema.prisma model has a DB-less stub, a kind that owns it or is a shared catalog model (guards against drift)', async () => {
        const schema = readFileSync(
            path.resolve(process.cwd(), 'prisma/schema.prisma'),
            'utf8',
        )
        const models = [...schema.matchAll(/^\s*model\s+(\w+)\s*\{/gm)].map(
            (m) => m[1],
        )
        expect(models.length).toBeGreaterThan(0)

        const { prisma, initPrisma } = await import('../../src/db/index')
        await initPrisma()
        // A registered kind owns its models (#229): its repository registers
        // them on first use, and refuses the stubs when there's no database.
        const { kinds } = await import('../../src/kinds/index')
        // The catalog's shared tables (#232) are registered by every work
        // and creator kind's adapter, so no one kind claims them.
        const { CATALOG_MODELS } = await import('../../src/kinds/prisma-works')
        const ownedByKinds = new Set([
            ...kinds.flatMap((k) => k.prismaModels),
            ...CATALOG_MODELS,
        ])

        for (const model of models) {
            // Prisma exposes models camel-cased (Profile -> profile, VideoGamePlatform -> videoGamePlatform).
            const key = model.charAt(0).toLowerCase() + model.slice(1)
            if (ownedByKinds.has(key)) continue
            expect(
                prisma[key],
                `missing DB-less stub for schema model "${model}" (prisma.${key})`,
            ).toBeDefined()
            expect(
                typeof prisma[key].findMany,
                `prisma.${key}.findMany should be a function`,
            ).toBe('function')
        }
    })

    it('installs a model a kind registers after initialisation (#229)', async () => {
        const { prisma, initPrisma, registerPrismaModel } = await import(
            '../../src/db/index'
        )
        await initPrisma()
        expect(prisma.movie).toBeUndefined()
        registerPrismaModel('movie')
        expect(typeof prisma.movie.findMany).toBe('function')
        await expect(prisma.movie.create({})).rejects.toThrow(
            'DATABASE_URL not configured',
        )
    })
})
