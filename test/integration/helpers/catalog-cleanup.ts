import { initPrisma, prisma, registerPrismaModel } from '../../../src/db'
import { CATALOG_MODELS } from '../../../src/kinds/prisma-works'

/**
 * Remove every catalog row a test run made (#232). Rows carry the run's tag in
 * their title or name.
 *
 * Deleting a work deletes its detail row, library entry, reviews and
 * contributions. Deleting a creator deletes its roles. A series goes by
 * title, once its entries are gone.
 */
export async function removeTaggedCatalogRows(tag: string): Promise<void> {
    await initPrisma()
    for (const model of CATALOG_MODELS) {
        registerPrismaModel(model)
    }
    const named = { name: { contains: tag } }
    await prisma.work.deleteMany({ where: { title: { contains: tag } } })
    // After the works: a series with entries can't be deleted (#274).
    await prisma.series.deleteMany({ where: { title: { contains: tag } } })
    await prisma.creator.deleteMany({ where: named })
}
