import { beforeEach, describe, expect, it } from 'vitest'
import { NotFoundError } from '../../../src/domain/errors'
import type {
    ContentCreatorDraft,
    ContentCreatorRepository,
} from '../../../src/kinds/content-creators/domain'

/**
 * What every ContentCreatorRepository must do (#230). Creators have a name,
 * not a title, and no rating, so this is their own contract rather than the
 * catalog one. Run against the in-memory adapter in the unit suite and
 * against Postgres in the db-integration job.
 */
export interface ContentCreatorContractFixture {
    repo: ContentCreatorRepository
    /** A string unique to this test, put in every name. */
    tag: string
    /** An id that no creator has. */
    missingId: number
}

export function contentCreatorRepositoryContract(
    adapter: string,
    setup: () => Promise<ContentCreatorContractFixture>,
): void {
    describe(`ContentCreatorRepository contract: ${adapter}`, () => {
        let f: ContentCreatorContractFixture

        beforeEach(async () => {
            f = await setup()
        })

        const draft = (
            over: Partial<ContentCreatorDraft> = {},
        ): ContentCreatorDraft => ({
            name: `${f.tag} Veritasium`,
            description: null,
            website: null,
            ...over,
        })

        it('creates a creator and reads back every field', async () => {
            const full = draft({
                description: 'Science videos',
                website: 'https://example.com',
            })
            const created = await f.repo.create(full)
            expect(created.createdAt).toBeInstanceOf(Date)
            expect(await f.repo.get(created.id)).toMatchObject(full)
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

        it('allows two creators with the same name', async () => {
            await f.repo.create(draft())
            await expect(f.repo.create(draft())).resolves.toBeTruthy()
        })

        it('updates only the fields in the patch, and can clear them', async () => {
            const created = await f.repo.create(
                draft({ description: 'keep me', website: 'https://a.example' }),
            )
            const updated = await f.repo.update(created.id, { website: null })
            expect(updated).toMatchObject({
                id: created.id,
                name: created.name,
                description: 'keep me',
                website: null,
            })
        })

        it('searches name and description, ignoring case', async () => {
            const named = await f.repo.create(
                draft({ name: `${f.tag} Smarter Every Day` }),
            )
            const described = await f.repo.create(
                draft({ description: `A ${f.tag.toUpperCase()}PALINDROME` }),
            )
            const ids = async (search: string) =>
                (await f.repo.list({ search }, { limit: 50, offset: 0 })).map(
                    (c) => c.id,
                )
            expect(await ids(`${f.tag} smarter`)).toEqual([named.id])
            expect(await ids(`${f.tag}palindrome`)).toEqual([described.id])
        })

        it('lists newest first and pages stably', async () => {
            const made = []
            for (let i = 0; i < 4; i++) {
                made.push(await f.repo.create(draft({ name: `${f.tag} ${i}` })))
            }
            const newestFirst = made.map((c) => c.id).reverse()
            const all = await f.repo.list(
                { search: f.tag },
                { limit: 50, offset: 0 },
            )
            expect(all.map((c) => c.id)).toEqual(newestFirst)
            const second = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 2 },
            )
            expect(second.map((c) => c.id)).toEqual(newestFirst.slice(2))
            expect(await f.repo.count({ search: f.tag })).toBe(4)
        })

        it('deletes a creator and returns it', async () => {
            const created = await f.repo.create(draft())
            expect((await f.repo.delete(created.id)).id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })
    })
}
