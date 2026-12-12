// The composition root: the one place that chooses concrete adapters. The MCP
// tools and the HTTP routes receive what they need from here instead of
// importing the database client, so tests can hand them in-memory adapters.
// (No IoC container: ADR 0011 keeps this to plain functions.)

import { type Clock, systemClock } from './domain/catalog-repository'
import type { BookRepository } from './kinds/books/domain'
import {
    type BookOperations,
    createBookOperations,
} from './kinds/books/operations'
import { createPrismaBookRepository } from './kinds/books/prisma-repository'
import { kinds } from './kinds/index'
import type { AnyRepository, KindOperations } from './kinds/resource-kind'

/** The adapters the application depends on. */
export interface Dependencies {
    books: BookRepository
    clock: Clock
    /**
     * Repositories for the registered kinds (`src/kinds/index.ts`), by kind
     * name. A kind left out gets its production (Prisma) adapter.
     */
    kinds?: Readonly<Record<string, AnyRepository>>
}

/** The use cases built on them, shared by tools and routes. */
export interface Services {
    books: BookOperations
    /** Each registered kind's use cases, by kind name. */
    kinds: ReadonlyMap<string, KindOperations>
}

/** Production wiring: Prisma-backed repositories and the system clock. */
export function productionDependencies(): Dependencies {
    return { books: createPrismaBookRepository(), clock: systemClock }
}

export function createServices(
    deps: Dependencies = productionDependencies(),
): Services {
    return {
        books: createBookOperations(deps),
        kinds: new Map(
            kinds.map((kind) => [
                kind.name,
                kind.createOperations(
                    deps.kinds?.[kind.name] ?? kind.productionRepository(),
                    deps.clock,
                ),
            ]),
        ),
    }
}
