import { pathToFileURL } from 'node:url'
import pkg from '@prisma/client'

const { PrismaClient } = pkg as any

import { PrismaPg } from '@prisma/adapter-pg'
import { ConflictError } from '../src/domain/errors'
import { type AuthorRepository, draftAuthor } from '../src/kinds/authors/domain'
import { createPrismaAuthorRepository } from '../src/kinds/authors/prisma-repository'
import { type BookRepository, draftBook } from '../src/kinds/books/domain'
import { createPrismaBookRepository } from '../src/kinds/books/prisma-repository'
import {
    type ContentCreatorRepository,
    draftContentCreator,
} from '../src/kinds/content-creators/domain'
import { createPrismaContentCreatorRepository } from '../src/kinds/content-creators/prisma-repository'
import { draftMovie, type MovieRepository } from '../src/kinds/movies/domain'
import { createPrismaMovieRepository } from '../src/kinds/movies/prisma-repository'
import {
    draftVideoGame,
    type VideoGameRepository,
} from '../src/kinds/videogames/domain'
import { createPrismaVideoGameRepository } from '../src/kinds/videogames/prisma-repository'
import { cptsdArticle } from './seed-data/cptsd'
import { resumeSkeleton } from './seed-data/resume'

// Lazily construct the real client so importing this module (e.g. from tests
// that inject a mock `db`) has no side effects and doesn't require DATABASE_URL.
let _prisma: any
function getPrisma() {
    if (!_prisma) {
        const dbUrl = process.env.DATABASE_URL
        if (!dbUrl) {
            throw new Error(
                'DATABASE_URL environment variable is required for seeding',
            )
        }
        _prisma = new PrismaClient({
            adapter: new PrismaPg({ connectionString: dbUrl }),
        })
    }
    return _prisma
}

/**
 * Upsert canonical, hand-curated content that must exist in every environment
 * (currently the published CPTSD article). This runs regardless of the
 * sample-data presence guard below: that guard short-circuits the bulk demo data
 * (ADR-0008), but canonical content added after a DB was first seeded must still
 * reach it via the deploy-time seed. Idempotent; tolerant of a not-yet-migrated
 * table so it never breaks the rest of the seed.
 */
async function ensureCanonicalContent(db: any) {
    try {
        await db.article.upsert({
            where: { slug: cptsdArticle.slug },
            update: {},
            create: cptsdArticle,
        })
        console.log('Ensured canonical article:', cptsdArticle.slug)
    } catch (err) {
        console.error(
            'Failed to ensure canonical article (is the Article table migrated?):',
            err,
        )
    }

    try {
        // Ensure the singleton résumé row exists. `update: {}` so re-seeding never
        // clobbers an edited résumé; real content arrives via PUT /api/resume.
        await db.resume.upsert({
            where: { id: 1 },
            update: {},
            create: { id: 1, document: resumeSkeleton },
        })
        console.log('Ensured singleton résumé row (id=1)')
    } catch (err) {
        console.error(
            'Failed to ensure résumé singleton (is the Resume table migrated?):',
            err,
        )
    }
}

/** The catalog repositories the seed writes sample data through. */
export interface CatalogRepositories {
    authors: AuthorRepository
    books: BookRepository
    movies: MovieRepository
    videoGames: VideoGameRepository
    contentCreators: ContentCreatorRepository
}

/** The Prisma repositories, over the seed's own client. */
function catalogRepositories(db: any): CatalogRepositories {
    const client = async () => db
    return {
        authors: createPrismaAuthorRepository(client),
        books: createPrismaBookRepository(client),
        movies: createPrismaMovieRepository(client),
        videoGames: createPrismaVideoGameRepository(client),
        contentCreators: createPrismaContentCreatorRepository(client),
    }
}

export async function runSeed(
    prismaClient?: any,
    repositories?: CatalogRepositories,
) {
    const db = prismaClient ?? getPrisma()

    // Canonical content is ensured on every run, even when the DB is already seeded.
    await ensureCanonicalContent(db)

    // Quick presence check to avoid re-seeding bulk sample data on every cold
    // start. Bryan's admin profile is the canonical marker.
    try {
        const existingAdmin = await db.profile.findUnique({
            where: { email: 'brn.dbn@gmail.com' },
        })
        if (existingAdmin) {
            console.log('DB already seeded; skipping sample data.')
            return
        }
    } catch (err) {
        // If the check fails (e.g., table missing), proceed with seeding to surface errors
        console.error('seed presence check failed; proceeding with seed:', err)
    }

    console.log('Seeding DB...')

    // Generate surrogate ids for profiles.
    const crypto = await import('crypto')
    // The identity-provider subject for Bryan's admin profile. Since #151 this
    // lands in `Profile.externalId` rather than being forced onto `Profile.id`,
    // so the surrogate key and the provider subject are no longer the same
    // value and reconciling them is a column update rather than a re-key (#90).
    const adminExternalId = process.env.ADMIN_SUPABASE_UUID
    if (!adminExternalId) {
        console.warn(
            'ADMIN_SUPABASE_UUID not set — seeding the admin Profile without an ' +
                'externalId. JWT admin auth will fall back to the email claim until ' +
                'this is set (see issues #90 and #151).',
        )
    }
    const bryanUuid = crypto.randomUUID()
    const adminUuid = crypto.randomUUID()

    // Create Bryan's admin profile. `issuer` is left NULL — the seed does not
    // know which issuer will mint the token, and the auth path matches a
    // NULL-issuer row on externalId alone.
    const bryanAdmin = await db.profile.upsert({
        where: { email: 'brn.dbn@gmail.com' },
        update: {
            isAdmin: true,
            ...(adminExternalId ? { externalId: adminExternalId } : {}),
        },
        create: {
            id: bryanUuid,
            externalId: adminExternalId ?? null,
            email: 'brn.dbn@gmail.com',
            name: 'Bryan DeBaun',
            isAdmin: true,
        },
    })

    // Create a test admin user (for local development only)
    const admin = await db.profile.upsert({
        where: { email: 'admin@example.com' },
        update: { isAdmin: true },
        create: {
            id: adminUuid,
            email: 'admin@example.com',
            name: 'Local Admin',
            isAdmin: true,
        },
    })

    console.log('Created admin profiles:', { bryanAdmin, admin })

    // Sample catalog data, through the kinds' repositories, so it is written
    // the way the API writes it: both shapes while #232's expand is live.
    const catalog = repositories ?? catalogRepositories(db)
    const now = new Date()
    const added = <T>(what: string, write: Promise<T>) =>
        write.catch((err) => {
            // A half-seeded database: keep what is there, add the rest.
            if (err instanceof ConflictError) {
                console.log(`${what} already present; skipped`)
                return null
            }
            throw err
        })

    const author1 = await catalog.authors.create(
        draftAuthor({
            name: 'Brandon Sanderson',
            bio: 'American fantasy and science fiction writer',
            website: 'https://www.brandonsanderson.com',
        }),
    )
    const author2 = await catalog.authors.create(
        draftAuthor({
            name: 'Patrick Rothfuss',
            bio: 'American writer of epic fantasy',
            website: 'https://www.patrickrothfuss.com',
        }),
    )

    const books = [
        await added(
            'The Way of Kings',
            catalog.books.create(
                draftBook(
                    {
                        title: 'The Way of Kings',
                        description:
                            'First book in The Stormlight Archive series',
                        isbn: '9780765326355',
                        publishedAt: new Date('2010-08-31'),
                        rating: 10,
                        review: 'Epic fantasy masterpiece. The worldbuilding is incredible.',
                        authorIds: [author1.id],
                    },
                    now,
                ),
            ),
        ),
        await added(
            'The Name of the Wind',
            catalog.books.create(
                draftBook(
                    {
                        title: 'The Name of the Wind',
                        description:
                            'First book in The Kingkiller Chronicle series',
                        isbn: '9780756404079',
                        publishedAt: new Date('2007-03-27'),
                        rating: 9,
                        review: 'Beautiful prose and compelling story.',
                        authorIds: [author2.id],
                    },
                    now,
                ),
            ),
        ),
        await added(
            'Mistborn: The Final Empire',
            catalog.books.create(
                draftBook(
                    {
                        title: 'Mistborn: The Final Empire',
                        description: 'First book in the Mistborn trilogy',
                        isbn: '9780765311788',
                        publishedAt: new Date('2006-07-17'),
                        authorIds: [author1.id],
                    },
                    now,
                ),
            ),
        ),
    ]

    const movies = []
    for (const movie of [
        {
            title: 'Dune',
            description: 'Epic science fiction adaptation',
            iasn: 'IASN-001',
            imdbId: 'tt1160419',
            releasedAt: new Date('2021-10-22'),
        },
        {
            title: 'Blade Runner 2049',
            description: 'Neo-noir science fiction film',
            iasn: 'IASN-002',
            imdbId: 'tt1856101',
            releasedAt: new Date('2017-10-06'),
        },
        {
            title: 'The Matrix',
            description: 'Groundbreaking sci-fi action film',
            iasn: 'IASN-003',
            imdbId: 'tt0133093',
            releasedAt: new Date('1999-03-31'),
        },
    ]) {
        movies.push(
            await added(
                movie.title,
                catalog.movies.create(draftMovie(movie, now)),
            ),
        )
    }

    const games = []
    for (const game of [
        {
            title: 'The Witcher 3',
            description: 'Open world RPG',
            platform: 'PC',
            igdbId: 'wg-001',
            releasedAt: new Date('2015-05-18'),
        },
        {
            title: 'God of War',
            description: 'Action-adventure',
            platform: 'PlayStation',
            igdbId: 'wg-002',
            releasedAt: new Date('2018-04-20'),
        },
        {
            title: 'Halo Infinite',
            description: 'First-person shooter',
            platform: 'Xbox',
            igdbId: 'wg-003',
            releasedAt: new Date('2021-12-08'),
        },
    ]) {
        games.push(
            await added(
                game.title,
                catalog.videoGames.create(draftVideoGame(game, now)),
            ),
        )
    }

    const contentCreators = []
    for (const creator of [
        {
            name: 'GameTheory',
            description: 'Video game analysis & lore',
            website: 'https://youtube.com/gametheory',
        },
        {
            name: 'FilmCritic',
            description: 'Film reviews and essays',
            website: 'https://filmcritic.example',
        },
        {
            name: 'IndieDevChannel',
            description: 'Indie game dev diaries',
            website: 'https://indiedev.example',
        },
    ]) {
        contentCreators.push(
            await catalog.contentCreators.create(draftContentCreator(creator)),
        )
    }

    // Note: the canonical CPTSD article is upserted by ensureCanonicalContent()
    // at the top of runSeed, so it is seeded even on an already-seeded DB.

    console.log({
        profiles: { bryanAdmin, admin },
        authors: [author1, author2],
        books,
        movies,
        games,
        contentCreators,
    })

    // Reset sequences to ensure they're ahead of any manually-inserted IDs (fixes CI test flakes with duplicate key violations)
    // Profile now uses UUID so no sequence to reset
    const sequenceResets = [
        // Authors take their creator's id (#232), so Author's own sequence
        // is never used; it is kept level anyway.
        { table: 'Author', sequence: 'Author_id_seq' },
        { table: 'Movie', sequence: 'Movie_id_seq' },
        { table: 'VideoGame', sequence: 'VideoGame_id_seq' },
        { table: 'ContentCreator', sequence: 'ContentCreator_id_seq' },
        { table: 'Article', sequence: 'Article_id_seq' },
    ]

    for (const { table, sequence } of sequenceResets) {
        try {
            await db.$executeRawUnsafe(
                `SELECT setval('"${sequence}"', (SELECT COALESCE(MAX(id), 1) FROM "${table}"))`,
            )
            console.log(`${table} sequence reset successfully`)
        } catch (err) {
            console.error(`Failed to reset ${table} sequence:`, err)
            // Non-fatal, continue
        }
    }
}

async function main() {
    try {
        await runSeed()
    } catch (e) {
        console.error(e)
        process.exit(1)
    } finally {
        await getPrisma().$disconnect()
    }
}

// Only run when executed directly (`node dist/seed.js` / `prisma db seed`),
// not when imported (e.g. by tests) — importing must have no side effects.
const isMain =
    !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
    main()
}
