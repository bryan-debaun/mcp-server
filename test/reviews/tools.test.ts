import { beforeEach, describe, expect, it } from 'vitest'
import type { Services } from '../../src/composition'
import { kinds } from '../../src/kinds/index'
import { registerReviewTools } from '../../src/reviews/tools'
import {
    memoryKindRepositories,
    memoryReviewOperations,
} from '../support/in-memory-composition'

// The review tools (#238) over in-memory stores for every registered kind.
type Handler = (args: any) => Promise<any>

const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW
const names = kinds.map((kind) => kind.name)

let tools: Map<string, { config: any; handler: Handler }>
let repos: ReturnType<typeof memoryKindRepositories>

beforeEach(() => {
    repos = memoryKindRepositories(clock)
    tools = new Map()
    const server: any = {
        registerTool: (name: string, config: any, handler: Handler) =>
            tools.set(name, { config, handler }),
    }
    const services = {
        kinds: new Map(),
        reviews: memoryReviewOperations(clock, repos),
    } as unknown as Services
    registerReviewTools(server, services, names)
})

const call = (name: string, args: object) => tools.get(name)!.handler(args)
const data = (result: any) => result.structuredContent

describe('review tools (#238)', () => {
    it('registers add, list, update and delete', () => {
        expect([...tools.keys()]).toEqual([
            'add-review',
            'list-reviews',
            'update-review',
            'delete-review',
        ])
    })

    it('offers every registered kind as a subject, from the registry', () => {
        const subject =
            tools.get('add-review')!.config.inputSchema.shape.subject
        expect(subject.options).toEqual(names)
    })

    it('adds, lists, edits and deletes a review of a creator', async () => {
        const author = await repos.author.create({
            name: 'Ted Chiang',
            bio: null,
            website: null,
        })
        const added = data(
            await call('add-review', {
                subject: 'author',
                id: author.id,
                rating: 9,
                body: 'Every story lands',
            }),
        )
        expect(added).toMatchObject({
            subject: 'author',
            subjectId: author.id,
            rating: 9,
            reviewedAt: NOW.toISOString(),
        })

        const listed = data(
            await call('list-reviews', { subject: 'author', id: author.id }),
        )
        expect(listed).toEqual({ reviews: [added], limit: 50, offset: 0 })

        const edited = data(
            await call('update-review', { reviewId: added.id, body: null }),
        )
        expect(edited).toMatchObject({ rating: 9, body: null })

        const deleted = data(
            await call('delete-review', { reviewId: added.id }),
        )
        expect(deleted).toEqual({
            message: 'Review deleted successfully',
            review: edited,
        })
    })

    it('answers errors as error results', async () => {
        const missing = await call('add-review', {
            subject: 'book',
            id: 404,
            rating: 5,
        })
        expect(missing.isError).toBe(true)
        expect(missing.content[0].text).toMatch(/Book not found/)

        const book: any = await kinds
            .find((kind) => kind.name === 'book')!
            .createOperations(repos.book, clock)
            .create({ title: 'Dune' })
        const empty = await call('add-review', { subject: 'book', id: book.id })
        expect(empty.isError).toBe(true)
        expect(empty.content[0].text).toMatch(/rating, some text, or both/)

        const unknown = await call('update-review', { reviewId: 77, rating: 3 })
        expect(unknown.isError).toBe(true)
        expect(unknown.content[0].text).toMatch(/Review not found/)
    })
})
