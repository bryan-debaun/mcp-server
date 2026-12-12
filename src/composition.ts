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

/** The adapters the application depends on. */
export interface Dependencies {
    books: BookRepository
    clock: Clock
}

/** The use cases built on them, shared by tools and routes. */
export interface Services {
    books: BookOperations
}

/** Production wiring: Prisma-backed repositories and the system clock. */
export function productionDependencies(): Dependencies {
    return { books: createPrismaBookRepository(), clock: systemClock }
}

export function createServices(
    deps: Dependencies = productionDependencies(),
): Services {
    return { books: createBookOperations(deps) }
}
