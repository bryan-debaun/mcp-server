import { initPrisma, prisma, registerPrismaModel } from '../../../src/db'
import { CATALOG_MODELS } from '../../../src/kinds/prisma-works'

/**
 * Remove every catalog row a test run made (#232). Rows carry the run's tag in
 * their title or name.
 *
 * Deleting a work deletes its detail row, library entry, reviews and
 * contributions. Deleting a creator deletes its roles. The old
 * content-creator rows, still written until #233 step 4, go by name; a series
 * by title, once its entries are gone.
 */
export async function removeTaggedCatalogRows(tag: string): Promise<void> {
    await initPrisma()
    for (const model of [...CATALOG_MODELS, 'contentCreator']) {
        registerPrismaModel(model)
    }
    const named = { name: { contains: tag } }
    await prisma.work.deleteMany({ where: { title: { contains: tag } } })
    // After the works: a series with entries can't be deleted (#274).
    await prisma.series.deleteMany({ where: { title: { contains: tag } } })
    await prisma.creator.deleteMany({ where: named })
    await prisma.contentCreator.deleteMany({ where: named })
}
