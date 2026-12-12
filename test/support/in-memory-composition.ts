// For tests that build the production app (`startHttpServer`,
// `registerDbDependentRoutes`) but must not touch a database: a
// `vi.mock('../../src/composition', ...)` factory that keeps the real module
// and makes `createServices()` default to in-memory repositories, for books
// (#228) and every registered kind (#229).
//
//   vi.mock('../../src/composition', async (original) =>
//       (await import('../support/in-memory-composition')).withInMemoryRepositories(original),
//   )
import type * as Composition from '../../src/composition'
import type { Clock } from '../../src/domain/catalog-repository'
import { createMemoryBookRepository } from '../../src/kinds/books/memory-repository'
import { kinds } from '../../src/kinds/index'
import type { AnyRepository } from '../../src/kinds/resource-kind'

/** In-memory repositories for every registered kind (#229). */
export function memoryKindRepositories(
    clock: Clock,
): Record<string, AnyRepository> {
    return Object.fromEntries(
        kinds.map((kind) => [kind.name, kind.memoryRepository(clock)]),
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
            return actual.createServices(
                deps ?? {
                    books: createMemoryBookRepository(),
                    clock,
                    kinds: memoryKindRepositories(clock),
                },
            )
        },
    }
}
