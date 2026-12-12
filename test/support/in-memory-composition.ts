// For tests that build the production app (`startHttpServer`,
// `registerDbDependentRoutes`) but must not touch a database: a
// `vi.mock('../../src/composition', ...)` factory that keeps the real module
// and makes `createServices()` default to in-memory repositories for every
// registered kind (#229, #230).
//
//   vi.mock('../../src/composition', async (original) =>
//       (await import('../support/in-memory-composition')).withInMemoryRepositories(original),
//   )
import type * as Composition from '../../src/composition'
import type { Clock } from '../../src/domain/catalog-repository'
import { kinds } from '../../src/kinds/index'
import type { AnyRepository } from '../../src/kinds/resource-kind'
import { createMemoryReviewRepository } from '../../src/reviews/memory-repository'
import {
    createReviewOperations,
    type ReviewOperations,
} from '../../src/reviews/operations'

/** In-memory repositories for every registered kind (#229). */
export function memoryKindRepositories(
    clock: Clock,
): Record<string, AnyRepository> {
    return Object.fromEntries(
        kinds.map((kind) => [kind.name, kind.memoryRepository(clock)]),
    )
}

/**
 * An in-memory review store over `repositories` (kind name → repository): a
 * subject exists when its kind's repository finds it.
 */
export function memoryReviewRepository(
    repositories: Readonly<Record<string, AnyRepository>>,
    clock: Clock,
) {
    return createMemoryReviewRepository(async ({ kind, id }) => {
        await repositories[kind].get(id)
    }, clock)
}

/** Review use cases over `memoryReviewRepository`, for those kinds. */
export function memoryReviewOperations(
    clock: Clock,
    repositories: Readonly<Record<string, AnyRepository>>,
): ReviewOperations {
    return createReviewOperations(
        memoryReviewRepository(repositories, clock),
        clock,
        Object.keys(repositories),
    )
}

export async function withInMemoryRepositories(
    importOriginal: () => Promise<unknown>,
): Promise<typeof Composition> {
    const actual = (await importOriginal()) as typeof Composition
    return {
        ...actual,
        createServices: (deps?: Composition.Dependencies) => {
            const clock = () => new Date()
            const repositories = memoryKindRepositories(clock)
            return actual.createServices(
                deps ?? {
                    clock,
                    kinds: repositories,
                    reviews: memoryReviewRepository(repositories, clock),
                },
            )
        },
    }
}
