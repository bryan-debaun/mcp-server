import { createPrismaSeriesRepository } from '../../../src/kinds/series/prisma-repository'
import type { SeriesSource } from '../../kinds/series-placement-contract'

/**
 * Real series for the placement contract (#274), titled with the test's tag
 * so `removeTaggedCatalogRows` removes them.
 */
export function prismaSeriesSource(kind: string): SeriesSource {
    const repo = createPrismaSeriesRepository()
    const other = kind === 'movie' ? 'book' : 'movie'
    let seq = 0
    const make = async (of: string, tag: string) =>
        (
            await repo.create({
                kind: of,
                title: `${tag} series ${++seq}`,
                description: null,
            })
        ).id
    return {
        make: (tag) => make(kind, tag),
        otherKind: (tag) => make(other, tag),
        missingId: 2_000_000_000,
    }
}
