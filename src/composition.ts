// The composition root: the one place that chooses concrete adapters. The MCP
// tools and the HTTP routes receive what they need from here instead of
// importing the database client, so tests can hand them in-memory adapters.
// (No IoC container: ADR 0011 keeps this to plain functions.)

import { type BetOperations, createBetOperations } from './betting/operations'
import { createPrismaBetRepository } from './betting/prisma-repository'
import {
    type CatalogLookupOperations,
    type CatalogSources,
    createCatalogLookupOperations,
    productionCatalogSources,
} from './catalog-lookup/operations'
import { config } from './config'
import type { BetRepository } from './domain/betting/repository'
import { type Clock, systemClock } from './domain/catalog-repository'
import type { IntegrationTokenRepository } from './domain/integrations/token-repository'
import type { ArticleRepository } from './domain/publishing/article-repository'
import type { DownloadRequestRepository } from './domain/publishing/download-request-repository'
import type { ResumeRepository } from './domain/publishing/resume-repository'
import type { ReviewRepository } from './domain/review'
import {
    createInstagramGraph,
    type InstagramGraph,
} from './integrations/instagram/graph'
import {
    createInstagramOperations,
    type InstagramOperations,
    type InstagramSettings,
} from './integrations/instagram/operations'
import { createTokenCipher } from './integrations/token-cipher'
import { createMemoryTokenRepository } from './integrations/token-memory-repository'
import { createPrismaTokenRepository } from './integrations/token-prisma-repository'
import { withAlbumDetails } from './kinds/albums/details'
import { albums } from './kinds/albums/index'
import { kinds } from './kinds/index'
import type { AnyRepository, KindOperations } from './kinds/resource-kind'
import {
    type ArticleOperations,
    createArticleOperations,
} from './publishing/articles/operations'
import { createPrismaArticleRepository } from './publishing/articles/prisma-repository'
import {
    createDownloadRequestOperations,
    type DownloadRequestOperations,
} from './publishing/download-requests/operations'
import { createPrismaDownloadRequestRepository } from './publishing/download-requests/prisma-repository'
import {
    createResumeOperations,
    type ResumeOperations,
} from './publishing/resume/operations'
import { createPrismaResumeRepository } from './publishing/resume/prisma-repository'
import {
    createReviewOperations,
    type ReviewOperations,
} from './reviews/operations'
import { createPrismaReviewRepository } from './reviews/prisma-repository'
import { createGitHubManuscript, type Manuscript } from './writing/github'
import {
    createWritingOperations,
    type WritingOperations,
} from './writing/operations'

/** The adapters the application depends on. */
export interface Dependencies {
    clock: Clock
    /**
     * Repositories for the registered kinds (`src/kinds/index.ts`), by kind
     * name. A kind left out gets its production (Prisma) adapter.
     */
    kinds?: Readonly<Record<string, AnyRepository>>
    /** The reviews of every kind (#238). Defaults to the Prisma adapter. */
    reviews?: ReviewRepository
    /** The bet tracker's store (#242). Defaults to the Prisma adapter. */
    bets?: BetRepository
    /** The articles (#243). Defaults to the Prisma adapter. */
    articles?: ArticleRepository
    /** The résumé (#243). Defaults to the Prisma adapter. */
    resume?: ResumeRepository
    /** Résumé download requests (#243). Defaults to the Prisma adapter. */
    downloadRequests?: DownloadRequestRepository
    /** The outside catalogs (#285). Defaults to the real ones. */
    catalogSources?: CatalogSources
    /**
     * Instagram (#286): its settings (null: not configured), the token store
     * and the Graph API. Each defaults to production's: the environment, the
     * encrypted Prisma store and the real API.
     */
    instagram?: {
        settings?: InstagramSettings | null
        tokens?: IntegrationTokenRepository
        graph?: InstagramGraph
    }
    /** The manuscript (null: not configured). Defaults to GitHub's. */
    manuscript?: Manuscript | null
}

/** The use cases built on them, shared by tools and routes. */
export interface Services {
    /** Each registered kind's use cases, by kind name. */
    kinds: ReadonlyMap<string, KindOperations>
    /** Reviews of anything a kind registers. */
    reviews: ReviewOperations
    /** The bet tracker: log, edit, settle, analyse (#242). */
    bets: BetOperations
    /** Articles: drafts, publishing, visibility (#243). */
    articles: ArticleOperations
    /** The résumé: public and private reads, replacing it (#243). */
    resume: ResumeOperations
    /** Résumé download requests: quota, approval, the download cap (#243). */
    downloadRequests: DownloadRequestOperations
    /** Suggestions and drafts from outside catalogs (#285). */
    catalog: CatalogLookupOperations
    /** Recent Instagram posts and the token behind them (#286). */
    instagram: InstagramOperations
    /** The manuscript: reads, search, proposed edits. */
    writing: WritingOperations
}

/** Production wiring: Prisma-backed repositories and the system clock. */
export function productionDependencies(): Dependencies {
    return { clock: systemClock }
}

export function createServices(
    deps: Dependencies = productionDependencies(),
): Services {
    const catalog = createCatalogLookupOperations(
        deps.catalogSources ?? productionCatalogSources(),
    )
    const operationsFor = (kind: (typeof kinds)[number]) => {
        const repository =
            deps.kinds?.[kind.name] ?? kind.productionRepository()
        const ops = kind.createOperations(repository, deps.clock)
        // Albums fetch their track list from MusicBrainz on save (#284).
        return kind.name === albums.name
            ? withAlbumDetails(ops, repository, catalog)
            : ops
    }
    return {
        kinds: new Map(kinds.map((kind) => [kind.name, operationsFor(kind)])),
        reviews: createReviewOperations(
            deps.reviews ??
                createPrismaReviewRepository(
                    new Map(
                        kinds.map((kind) => [kind.name, kind.reviewTargets()]),
                    ),
                ),
            deps.clock,
            kinds.map((kind) => kind.name),
        ),
        bets: createBetOperations(
            deps.bets ?? createPrismaBetRepository(),
            deps.clock,
        ),
        articles: createArticleOperations(
            deps.articles ?? createPrismaArticleRepository(),
            deps.clock,
        ),
        resume: createResumeOperations(
            deps.resume ?? createPrismaResumeRepository(),
        ),
        downloadRequests: createDownloadRequestOperations(
            deps.downloadRequests ?? createPrismaDownloadRequestRepository(),
            deps.clock,
        ),
        catalog,
        instagram: createInstagramOperations({
            ...instagramDependencies(deps.instagram),
            clock: deps.clock,
        }),
        writing: createWritingOperations(
            deps.manuscript !== undefined
                ? deps.manuscript
                : productionManuscript(),
        ),
    }
}

function productionManuscript(): Manuscript | null {
    const { enabled, repository, token } = config.writing
    return enabled && repository && token
        ? createGitHubManuscript({ repository, token })
        : null
}

/** Instagram's settings and adapters: the given ones, else production's. */
function instagramDependencies(given: Dependencies['instagram'] = {}) {
    const { instagram } = config
    const settings =
        given.settings !== undefined
            ? given.settings
            : instagram.enabled
              ? {
                    seedToken: instagram.seedToken as string,
                    userId: instagram.userId as string,
                }
              : null
    // Unconfigured, nothing is ever stored, and there may be no key.
    const tokens =
        given.tokens ??
        (settings && instagram.encryptionKey
            ? createPrismaTokenRepository(
                  createTokenCipher(instagram.encryptionKey),
              )
            : createMemoryTokenRepository())
    return {
        settings,
        tokens,
        graph: given.graph ?? createInstagramGraph(),
    }
}
