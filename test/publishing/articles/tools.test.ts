import { beforeEach, describe, expect, it } from 'vitest'
import { createServices } from '../../../src/composition'
import { UnavailableError } from '../../../src/domain/errors'
import type { ArticleRepository } from '../../../src/domain/publishing/article-repository'
import { createMemoryArticleRepository } from '../../../src/publishing/articles/memory-repository'
import { registerArticleTools } from '../../../src/publishing/articles/tools'

// The article tools over the article use cases (#243), on an in-memory
// store: what they used to do against the database.
const NOW = new Date('2026-12-12T20:00:00.000Z')

type Handler = (args: any) => Promise<any>
let handlers: Map<string, Handler>

function register(articles: ArticleRepository) {
    handlers = new Map()
    const server: any = {
        registerTool: (name: string, _cfg: unknown, handler: Handler) =>
            handlers.set(name, handler),
    }
    registerArticleTools(server, createServices({ clock: () => NOW, articles }))
}

beforeEach(() => register(createMemoryArticleRepository(() => NOW)))

async function call(name: string, args: object) {
    const res = await handlers.get(name)!(args)
    const text: string = res.content[0].text
    return {
        isError: !!res.isError,
        data: res.isError ? text : JSON.parse(text),
    }
}

const essay = { slug: 's', title: 't', body: 'b' }

describe('article tools — create-article', () => {
    it('stamps publishedAt when publishing without an explicit date', async () => {
        const { data } = await call('create-article', {
            ...essay,
            status: 'published',
        })
        expect(data).toMatchObject({
            id: 1,
            status: 'published',
            publishedAt: NOW.toISOString(),
            tags: [],
            summary: null,
        })
    })

    it('keeps an explicit publication date', async () => {
        const { data } = await call('create-article', {
            ...essay,
            status: 'published',
            publishedAt: '2026-06-01T00:00:00.000Z',
        })
        expect(data.publishedAt).toBe('2026-06-01T00:00:00.000Z')
    })

    it('defaults to draft with no publishedAt', async () => {
        const { data } = await call('create-article', essay)
        expect(data.status).toBe('draft')
        expect(data.publishedAt).toBeNull()
    })

    it('refuses an empty title, a bad date or a taken slug', async () => {
        expect(
            await call('create-article', { ...essay, title: '' }),
        ).toMatchObject({
            isError: true,
            data: expect.stringMatching(/title is required/),
        })
        expect(
            await call('create-article', { ...essay, publishedAt: 'soon' }),
        ).toMatchObject({
            isError: true,
            data: expect.stringMatching(/Invalid publishedAt/),
        })
        await call('create-article', essay)
        expect(await call('create-article', essay)).toMatchObject({
            isError: true,
            data: expect.stringMatching(/slug already exists/),
        })
    })

    it('surfaces an error result when the store is down', async () => {
        const down = async () => {
            throw new UnavailableError('DATABASE_URL not configured')
        }
        register({
            list: down,
            getBySlug: down,
            create: down,
            update: down,
            delete: down,
        })
        const res = await call('create-article', essay)
        expect(res).toMatchObject({
            isError: true,
            data: expect.stringMatching(/DATABASE_URL not configured/),
        })
    })
})

describe('article tools — list-articles (published-only by default)', () => {
    beforeEach(async () => {
        await call('create-article', { ...essay, slug: 'draft' })
        await call('create-article', {
            ...essay,
            slug: 'pub',
            status: 'published',
            tags: ['health'],
        })
    })

    it('lists published only when no status is given', async () => {
        const { data } = await call('list-articles', {})
        expect(data.articles.map((a: any) => a.slug)).toEqual(['pub'])
        expect(data).toMatchObject({ total: 1, limit: 50, offset: 0 })
    })

    it('returns both statuses for status=all', async () => {
        const { data } = await call('list-articles', { status: 'all' })
        expect(data.articles.map((a: any) => a.slug)).toEqual(['draft', 'pub'])
    })

    it('filters by tag', async () => {
        const { data } = await call('list-articles', {
            status: 'all',
            tag: 'health',
        })
        expect(data.articles.map((a: any) => a.slug)).toEqual(['pub'])
    })
})

describe('article tools — get-article (visibility)', () => {
    beforeEach(async () => {
        await call('create-article', { ...essay, slug: 'draft' })
        await call('create-article', {
            ...essay,
            slug: 'pub',
            status: 'published',
        })
    })

    it('hides a draft from a published-only read', async () => {
        expect(await call('get-article', { slug: 'draft' })).toEqual({
            isError: true,
            data: 'Error: Article not found',
        })
    })

    it('returns a draft when status=all (admin context)', async () => {
        const { data } = await call('get-article', {
            slug: 'draft',
            status: 'all',
        })
        expect(data.slug).toBe('draft')
    })

    it('returns a published article on a default read', async () => {
        const { data } = await call('get-article', { slug: 'pub' })
        expect(data.status).toBe('published')
    })

    it('does not find a missing article', async () => {
        expect(await call('get-article', { slug: 'nope' })).toMatchObject({
            isError: true,
            data: 'Error: Article not found',
        })
    })
})

describe('article tools — update/delete', () => {
    it('update changes the given fields and renames via newSlug', async () => {
        await call('create-article', { ...essay, summary: 'keep' })
        const { data } = await call('update-article', {
            slug: 's',
            title: 'T2',
            newSlug: 's2',
            publishedAt: '',
        })
        expect(data).toMatchObject({
            slug: 's2',
            title: 'T2',
            summary: 'keep',
            publishedAt: null,
        })
        expect(
            (await call('get-article', { slug: 's2', status: 'all' })).data,
        ).toEqual(data)
    })

    it('update of a missing article is not found', async () => {
        expect(
            await call('update-article', { slug: 'nope', title: 'x' }),
        ).toMatchObject({ isError: true, data: 'Error: Article not found' })
    })

    it('delete removes by slug', async () => {
        const created = (await call('create-article', essay)).data
        const { data } = await call('delete-article', { slug: 's' })
        expect(data).toEqual({
            message: 'Article deleted successfully',
            article: created,
        })
        expect(
            (await call('get-article', { slug: 's', status: 'all' })).isError,
        ).toBe(true)
    })
})
