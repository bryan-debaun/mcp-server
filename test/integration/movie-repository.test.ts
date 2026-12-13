import { randomUUID } from 'node:crypto'
import { afterAll, describe, it } from 'vitest'
import { initPrisma } from '../../src/db'
import { createPrismaMovieRepository } from '../../src/kinds/movies/prisma-repository'
import { movieRepositoryContract } from '../kinds/movies/repository-contract'
import { removeTaggedCatalogRows } from './helpers/catalog-cleanup'
import { prismaSeriesSource } from './helpers/series-source'

// The MovieRepository contract (#229) against real Postgres, in the
// db-integration job. The database is shared with the seed data, so every row
// this creates carries a per-run tag and is removed afterwards.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('MovieRepository contract: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    // One prefix per run (for cleanup), one tag per test (for isolation).
    const runTag = `contract-${randomUUID().slice(0, 8)}`
    let testSeq = 0

    afterAll(() => removeTaggedCatalogRows(runTag))

    movieRepositoryContract('Prisma', async () => {
        await initPrisma()
        return {
            repo: createPrismaMovieRepository(),
            tag: `${runTag}-t${++testSeq}-`,
            missingId: 2_000_000_000,
            series: prismaSeriesSource('movie'),
        }
    })
}
