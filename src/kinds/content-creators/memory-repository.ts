// In-memory ContentCreatorRepository, for tests. Held to the same contract
// as the Prisma adapter by `test/kinds/content-creators/repository-contract.ts`.

import type { Clock } from '../../domain/catalog-repository'
import { createMemoryCatalogRepository, matchesSearch } from '../memory-support'
import type {
    ContentCreator,
    ContentCreatorDraft,
    ContentCreatorFilter,
    ContentCreatorPatch,
    ContentCreatorRepository,
} from './domain'

export function createMemoryContentCreatorRepository(
    clock: Clock = () => new Date(),
): ContentCreatorRepository {
    return createMemoryCatalogRepository<
        ContentCreator,
        ContentCreatorDraft,
        ContentCreatorPatch,
        ContentCreatorFilter
    >(
        {
            entity: 'Content creator',
            // Nothing is unique: two creators may share a name.
            unique: [],
            conflict: '',
            matches: (creator, filter) =>
                matchesSearch(filter.search, creator.name, creator.description),
        },
        clock,
    )
}
