// For tests that build the production app (`startHttpServer`,
// `registerDbDependentRoutes`) but must not touch a database: a
// `vi.mock('../../src/composition', ...)` factory that keeps the real module
// and makes `createServices()` default to in-memory repositories (#228).
//
//   vi.mock('../../src/composition', async (original) =>
//       (await import('../support/in-memory-composition')).withInMemoryRepositories(original),
//   )
import type * as Composition from '../../src/composition'
import { createMemoryBookRepository } from '../../src/kinds/books/memory-repository'

export async function withInMemoryRepositories(
    importOriginal: () => Promise<unknown>,
): Promise<typeof Composition> {
    const actual = (await importOriginal()) as typeof Composition
    return {
        ...actual,
        createServices: (deps?: Composition.Dependencies) =>
            actual.createServices(
                deps ?? {
                    books: createMemoryBookRepository(),
                    clock: () => new Date(),
                },
            ),
    }
}
