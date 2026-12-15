// For tests that build the production app (`startHttpServer`,
// `registerDbDependentRoutes`) but must not touch a database: a
// `vi.mock('../../src/composition', ...)` factory that keeps the real module
// and makes `createServices()` default to in-memory repositories for every
// registered kind (#229, #230), and the reviews, bets, articles, résumé and download-request stores too.
//
//   vi.mock('../../src/composition', async (original) =>
//       (await import('../support/in-memory-composition')).withInMemoryRepositories(original),
//   )

import { createMemoryBetRepository } from '../../src/betting/memory-repository'
import {
    type BetOperations,
    createBetOperations,
} from '../../src/betting/operations'
import type * as Composition from '../../src/composition'
import type { Clock } from '../../src/domain/catalog-repository'
import { createInstagramGraph } from '../../src/integrations/instagram/graph'
import {
    createInstagramOperations,
    type InstagramOperations,
} from '../../src/integrations/instagram/operations'
import { createMemoryTokenRepository } from '../../src/integrations/token-memory-repository'
import { kinds } from '../../src/kinds/index'
import type { AnyRepository } from '../../src/kinds/resource-kind'
import { createMemoryArticleRepository } from '../../src/publishing/articles/memory-repository'
import {
    type ArticleOperations,
    createArticleOperations,
} from '../../src/publishing/articles/operations'
import { createMemoryDownloadRequestRepository } from '../../src/publishing/download-requests/memory-repository'
import {
    createDownloadRequestOperations,
    type DownloadRequestOperations,
} from '../../src/publishing/download-requests/operations'
import { createMemoryResumeRepository } from '../../src/publishing/resume/memory-repository'
import {
    createResumeOperations,
    type ResumeOperations,
} from '../../src/publishing/resume/operations'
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

/** Article use cases over a fresh in-memory store (#243). */
export function memoryArticleOperations(clock: Clock): ArticleOperations {
    return createArticleOperations(createMemoryArticleRepository(clock), clock)
}

/** Résumé use cases over a fresh in-memory store (#243). */
export function memoryResumeOperations(clock: Clock): ResumeOperations {
    return createResumeOperations(createMemoryResumeRepository(clock))
}

/** Download-request use cases over a fresh in-memory store (#243). */
export function memoryDownloadRequestOperations(
    clock: Clock,
): DownloadRequestOperations {
    return createDownloadRequestOperations(
        createMemoryDownloadRequestRepository(clock),
        clock,
    )
}

/**
 * Instagram not configured (#286): every call is a 503, and nothing reaches
 * Instagram or a database, whatever the environment says.
 */
export function unconfiguredInstagram(clock: Clock): InstagramOperations {
    return createInstagramOperations({
        settings: null,
        tokens: createMemoryTokenRepository(),
        graph: createInstagramGraph({
            fetch: () => Promise.reject(new Error('no network in tests')),
        }),
        clock,
    })
}

/** Bet use cases over a fresh in-memory store (#242). */
export function memoryBetOperations(clock: Clock): BetOperations {
    return createBetOperations(createMemoryBetRepository(clock), clock)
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
                    bets: createMemoryBetRepository(clock),
                    articles: createMemoryArticleRepository(clock),
                    resume: createMemoryResumeRepository(clock),
                    downloadRequests:
                        createMemoryDownloadRequestRepository(clock),
                    instagram: {
                        settings: null,
                        tokens: createMemoryTokenRepository(),
                    },
                    manuscript: null,
                },
            )
        },
    }
}
