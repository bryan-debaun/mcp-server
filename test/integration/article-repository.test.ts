import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import { createPrismaArticleRepository } from '../../src/publishing/articles/prisma-repository'
import { articleRepositoryContract } from '../publishing/articles/article-repository-contract'

// Articles against real Postgres (#243), in the db-integration job. Each
// test's slugs and tag start with a run tag no other row has, and the run
// removes them after.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('ArticleRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const runTag = `articles-${randomUUID().slice(0, 8)}`
    let seq = 0

    beforeAll(() => initPrisma())
    afterAll(async () => {
        await prisma.article.deleteMany({
            where: { slug: { startsWith: runTag } },
        })
    })

    articleRepositoryContract('Prisma', async () => ({
        repo: createPrismaArticleRepository(),
        run: `${runTag}-${++seq}`,
    }))
}
