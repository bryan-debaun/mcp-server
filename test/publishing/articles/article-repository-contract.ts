import { beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, NotFoundError } from '../../../src/domain/errors'
import {
    type ArticleInput,
    draftArticle,
} from '../../../src/domain/publishing/article'
import type { ArticleRepository } from '../../../src/domain/publishing/article-repository'

/**
 * What every `ArticleRepository` must do (#243). The unit suite runs it
 * against the in-memory adapter; the db-integration job against Postgres.
 */
export interface ArticleContractFixture {
    repo: ArticleRepository
    /**
     * Unique to this test: slugs start with it, and every article carries it
     * as a tag, so a list filtered by it sees only this test's articles.
     */
    run: string
}

export function articleRepositoryContract(
    name: string,
    setUp: () => Promise<ArticleContractFixture>,
): void {
    describe(`${name}: ArticleRepository contract`, () => {
        let f: ArticleContractFixture
        const slug = (s: string) => `${f.run}-${s}`
        const create = (s: string, fields: ArticleInput = {}) =>
            f.repo.create(
                draftArticle(
                    {
                        slug: slug(s),
                        title: `Title ${s}`,
                        body: '# Body',
                        ...fields,
                        tags: [f.run, ...(fields.tags ?? [])],
                    },
                    new Date('2026-12-01T12:00:00.000Z'),
                ),
            )
        const list = (filter: object = {}, page = { limit: 50, offset: 0 }) =>
            f.repo.list({ tag: f.run, ...filter }, page)
        const slugs = async (filter: object = {}) =>
            (await list(filter)).map((a) => a.slug.slice(f.run.length + 1))

        beforeEach(async () => {
            f = await setUp()
        })

        it('creates an article and reads it back by slug', async () => {
            const created = await create('a', {
                summary: 'Short',
                status: 'published',
                tags: ['essay'],
            })
            expect(created).toMatchObject({
                slug: slug('a'),
                title: 'Title a',
                summary: 'Short',
                body: '# Body',
                status: 'published',
                tags: [f.run, 'essay'],
                publishedAt: new Date('2026-12-01T12:00:00.000Z'),
            })
            expect(created.id).toEqual(expect.any(Number))
            expect(created.createdAt).toBeInstanceOf(Date)
            expect(created.updatedAt).toBeInstanceOf(Date)
            expect(await f.repo.getBySlug(slug('a'))).toEqual(created)
        })

        it('keeps a draft undated with no summary', async () => {
            const created = await create('d')
            expect(created).toMatchObject({
                status: 'draft',
                summary: null,
                publishedAt: null,
            })
        })

        it('refuses a slug that is taken', async () => {
            await create('a')
            const again = create('a')
            await expect(again).rejects.toBeInstanceOf(ConflictError)
            await expect(again).rejects.toThrow('slug already exists')
        })

        it('does not find a slug no article has', async () => {
            const missing = f.repo.getBySlug(slug('missing'))
            await expect(missing).rejects.toBeInstanceOf(NotFoundError)
            await expect(missing).rejects.toThrow('Article not found')
            await expect(
                f.repo.update(slug('missing'), { title: 'x' }),
            ).rejects.toBeInstanceOf(NotFoundError)
            await expect(f.repo.delete(slug('missing'))).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('updates only the fields given', async () => {
            const created = await create('a', { summary: 'Short' })
            const updated = await f.repo.update(slug('a'), {
                title: 'New title',
                status: 'published',
                publishedAt: new Date('2026-12-05T00:00:00.000Z'),
            })
            expect(updated).toMatchObject({
                id: created.id,
                slug: slug('a'),
                title: 'New title',
                summary: 'Short',
                body: '# Body',
                status: 'published',
                publishedAt: new Date('2026-12-05T00:00:00.000Z'),
            })
            expect(await f.repo.getBySlug(slug('a'))).toEqual(updated)
        })

        it('clears the publication date with null', async () => {
            await create('a', { status: 'published' })
            const updated = await f.repo.update(slug('a'), {
                status: 'draft',
                publishedAt: null,
            })
            expect(updated.publishedAt).toBeNull()
        })

        it('renames a slug, and refuses a rename onto a taken one', async () => {
            await create('a')
            await create('b')
            const renamed = await f.repo.update(slug('a'), { slug: slug('c') })
            expect(renamed.slug).toBe(slug('c'))
            await expect(f.repo.getBySlug(slug('a'))).rejects.toBeInstanceOf(
                NotFoundError,
            )
            await expect(
                f.repo.update(slug('c'), { slug: slug('b') }),
            ).rejects.toBeInstanceOf(ConflictError)
        })

        it('deletes an article and returns it', async () => {
            const created = await create('a')
            expect(await f.repo.delete(slug('a'))).toEqual(created)
            await expect(f.repo.getBySlug(slug('a'))).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('lists undated drafts first, then newest published', async () => {
            await create('old', {
                status: 'published',
                publishedAt: new Date('2026-01-01T00:00:00.000Z'),
            })
            await create('new', {
                status: 'published',
                publishedAt: new Date('2026-02-01T00:00:00.000Z'),
            })
            await create('draft')
            expect(await slugs()).toEqual(['draft', 'new', 'old'])
        })

        it('filters by status, tag and search', async () => {
            await create('pub', {
                status: 'published',
                title: 'Trauma and memory',
                tags: [`${f.run}-health`],
            })
            await create('draft', { summary: 'On MEMORY palaces' })
            await create('other', { title: 'Cooking' })

            expect(await slugs({ status: 'published' })).toEqual(['pub'])
            expect((await slugs({ status: 'draft' })).sort()).toEqual([
                'draft',
                'other',
            ])
            expect(await slugs({ tag: `${f.run}-health` })).toEqual(['pub'])
            expect((await slugs({ search: 'memory' })).sort()).toEqual([
                'draft',
                'pub',
            ])
        })

        it('pages', async () => {
            for (const day of [1, 2, 3]) {
                await create(`p${day}`, {
                    status: 'published',
                    publishedAt: new Date(`2026-03-0${day}T00:00:00.000Z`),
                })
            }
            const page = await list({}, { limit: 1, offset: 1 })
            expect(page.map((a) => a.slug)).toEqual([slug('p2')])
        })
    })
}
