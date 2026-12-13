import { beforeEach, describe, expect, it } from 'vitest'
import { NotFoundError } from '../../../src/domain/errors'
import type {
    AuthorBook,
    AuthorDraft,
    AuthorRepository,
} from '../../../src/kinds/authors/domain'

/**
 * What every AuthorRepository must do (#230). Run against the in-memory
 * adapter in the unit suite and against Postgres in the db-integration job.
 */
export interface AuthorContractFixture {
    repo: AuthorRepository
    /** A string unique to this test, put in every name and title. */
    tag: string
    /** An id that no author has. */
    missingId: number
    /** Make a book titled `title` that names the author. */
    link(authorId: number, title: string): Promise<AuthorBook>
}

export function authorRepositoryContract(
    adapter: string,
    setup: () => Promise<AuthorContractFixture>,
): void {
    describe(`AuthorRepository contract: ${adapter}`, () => {
        let f: AuthorContractFixture

        beforeEach(async () => {
            f = await setup()
        })

        const draft = (over: Partial<AuthorDraft> = {}): AuthorDraft => ({
            name: `${f.tag} Calvino`,
            bio: null,
            website: null,
            ...over,
        })
        const page = { limit: 50, offset: 0 }

        it('creates an author with no books and reads back every field', async () => {
            const full = draft({
                bio: 'Wrote Invisible Cities',
                website: 'https://example.com',
            })
            const created = await f.repo.create(full)
            expect(created.createdAt).toBeInstanceOf(Date)
            expect(created.books).toEqual([])
            expect(await f.repo.get(created.id)).toMatchObject({
                ...full,
                books: [],
            })
        })

        it('throws NotFoundError for a missing id on get, update and delete', async () => {
            await expect(f.repo.get(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
            await expect(
                f.repo.update(f.missingId, { name: 'x' }),
            ).rejects.toBeInstanceOf(NotFoundError)
            await expect(f.repo.delete(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('allows two authors with the same name', async () => {
            await f.repo.create(draft())
            await expect(f.repo.create(draft())).resolves.toBeTruthy()
        })

        it('updates only the fields in the patch, and can clear them', async () => {
            const created = await f.repo.create(
                draft({ bio: 'keep me', website: 'https://a.example' }),
            )
            const updated = await f.repo.update(created.id, { website: null })
            expect(updated).toMatchObject({
                id: created.id,
                name: created.name,
                bio: 'keep me',
                website: null,
            })
        })

        it('searches name and bio, ignoring case', async () => {
            const named = await f.repo.create(
                draft({ name: `${f.tag} Borges` }),
            )
            const described = await f.repo.create(
                draft({ bio: `A ${f.tag.toUpperCase()}LABYRINTH` }),
            )
            const ids = async (search: string) =>
                (await f.repo.list({ search }, page)).map((a) => a.id)
            expect(await ids(`${f.tag} borges`)).toEqual([named.id])
            expect(await ids(`${f.tag}labyrinth`)).toEqual([described.id])
        })

        it('lists by name and pages stably', async () => {
            const made: Record<string, number> = {}
            for (const letter of ['C', 'A', 'D', 'B']) {
                made[letter] = (
                    await f.repo.create(draft({ name: `${f.tag} ${letter}` }))
                ).id
            }
            const byName = ['A', 'B', 'C', 'D'].map((letter) => made[letter])
            const all = await f.repo.list({ search: f.tag }, page)
            expect(all.map((a) => a.id)).toEqual(byName)
            const second = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 2 },
            )
            expect(second.map((a) => a.id)).toEqual(byName.slice(2))
            expect(await f.repo.count({ search: f.tag })).toBe(4)
        })

        it("reads an author's books in title order, on get and in lists", async () => {
            const author = await f.repo.create(draft())
            const later = await f.link(author.id, `${f.tag} Zeno`)
            const earlier = await f.link(author.id, `${f.tag} Anna`)
            expect((await f.repo.get(author.id)).books).toEqual([
                earlier,
                later,
            ])
            const [listed] = await f.repo.list({ search: f.tag }, page)
            expect(listed.books).toEqual([earlier, later])
        })

        it('deletes an author and returns it', async () => {
            const created = await f.repo.create(draft())
            await f.link(created.id, `${f.tag} Orphan`)
            expect((await f.repo.delete(created.id)).id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })
    })
}
