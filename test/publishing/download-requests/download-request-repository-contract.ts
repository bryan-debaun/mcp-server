import { beforeEach, describe, expect, it } from 'vitest'
import { NotFoundError } from '../../../src/domain/errors'
import {
    approve,
    newRequest,
} from '../../../src/domain/publishing/download-request'
import type { DownloadRequestRepository } from '../../../src/domain/publishing/download-request-repository'

/**
 * What every `DownloadRequestRepository` must do (#243). The unit suite runs
 * it against the in-memory adapter; the db-integration job against Postgres,
 * where the concurrent-download case is the one that matters.
 */
export interface DownloadRequestContractFixture {
    repo: DownloadRequestRepository
    /** A user id no other request has, so lists see only this test's. */
    userId: string
}

const HOUR = 60 * 60 * 1000

export function downloadRequestRepositoryContract(
    name: string,
    setUp: () => Promise<DownloadRequestContractFixture>,
): void {
    describe(`${name}: DownloadRequestRepository contract`, () => {
        let f: DownloadRequestContractFixture
        const create = (reason?: string) =>
            f.repo.create(
                newRequest(
                    {
                        userId: f.userId,
                        userEmail: `${f.userId}@example.test`,
                        reason,
                    },
                    0,
                ),
            )
        /** A request approved just now, so its window is open. */
        const approved = async () => {
            const request = await create()
            return f.repo.update(request.id, approve(request, new Date()))
        }
        const page = { limit: 50, offset: 0 }

        beforeEach(async () => {
            f = await setUp()
        })

        it('creates a pending request with no downloads and reads it back', async () => {
            const created = await create('hiring')
            expect(created).toMatchObject({
                userId: f.userId,
                userEmail: `${f.userId}@example.test`,
                reason: 'hiring',
                status: 'pending',
                adminNote: null,
                downloadCount: 0,
                approvedAt: null,
                expiresAt: null,
            })
            expect(created.id).toEqual(expect.any(String))
            expect(created.createdAt).toBeInstanceOf(Date)
            expect(await f.repo.get(created.id)).toEqual(created)
        })

        it('does not find an id no request has', async () => {
            const missing = f.repo.get(`${f.userId}-missing`)
            await expect(missing).rejects.toBeInstanceOf(NotFoundError)
            await expect(missing).rejects.toThrow(
                'Resume download request not found',
            )
            await expect(
                f.repo.update(`${f.userId}-missing`, { status: 'denied' }),
            ).rejects.toBeInstanceOf(NotFoundError)
        })

        it('updates the fields given', async () => {
            const created = await create()
            const updated = await f.repo.update(created.id, {
                status: 'denied',
                adminNote: 'no',
            })
            expect(updated).toEqual({
                ...created,
                status: 'denied',
                adminNote: 'no',
            })
        })

        it('lists newest first, filtered by user and stored status, and pages', async () => {
            const first = await create()
            const second = await create()
            await f.repo.update(first.id, { status: 'denied' })
            const ids = async (filter: object, p = page) =>
                (await f.repo.list({ userId: f.userId, ...filter }, p)).map(
                    (r) => r.id,
                )

            expect(await ids({})).toEqual([second.id, first.id])
            expect(await ids({ status: 'denied' })).toEqual([first.id])
            expect(await ids({}, { limit: 1, offset: 1 })).toEqual([first.id])
        })

        it("counts a user's requests since a moment", async () => {
            const before = new Date(Date.now() - HOUR)
            await create()
            await create()
            expect(await f.repo.countSince(f.userId, before)).toBe(2)
            expect(
                await f.repo.countSince(f.userId, new Date(Date.now() + HOUR)),
            ).toBe(0)
            expect(await f.repo.countSince(`${f.userId}-other`, before)).toBe(0)
        })

        it('records a download against an open approval, up to the cap', async () => {
            const request = await approved()
            const now = new Date()
            const once = await f.repo.recordDownload(request.id, now, 2)
            expect(once).toMatchObject({ id: request.id, downloadCount: 1 })
            expect(
                (await f.repo.recordDownload(request.id, now, 2))
                    ?.downloadCount,
            ).toBe(2)
            expect(await f.repo.recordDownload(request.id, now, 2)).toBeNull()
            expect((await f.repo.get(request.id)).downloadCount).toBe(2)
        })

        it('refuses a download outside the window, unapproved, or unknown', async () => {
            const request = await approved()
            const after = new Date(request.expiresAt!.getTime() + 1)
            expect(await f.repo.recordDownload(request.id, after, 3)).toBeNull()

            const pending = await create()
            expect(
                await f.repo.recordDownload(pending.id, new Date(), 3),
            ).toBeNull()
            expect(
                await f.repo.recordDownload(
                    `${f.userId}-missing`,
                    new Date(),
                    3,
                ),
            ).toBeNull()
            expect((await f.repo.get(request.id)).downloadCount).toBe(0)
        })

        it('never counts past the cap, however many downloads race', async () => {
            const request = await approved()
            const now = new Date()
            const results = await Promise.all(
                Array.from({ length: 5 }, () =>
                    f.repo.recordDownload(request.id, now, 3),
                ),
            )
            expect(results.filter((r) => r !== null)).toHaveLength(3)
            expect((await f.repo.get(request.id)).downloadCount).toBe(3)
        })
    })
}
