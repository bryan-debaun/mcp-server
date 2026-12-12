import { beforeEach, describe, expect, it } from 'vitest'
import { type BetDraft, draftBet } from '../../src/domain/betting/bet'
import type { BetRepository } from '../../src/domain/betting/repository'
import { NotFoundError } from '../../src/domain/errors'

/**
 * What every `BetRepository` must do (#242). The unit suite runs it against
 * the in-memory adapter; the db-integration job against Postgres.
 */
export interface BetContractFixture {
    repo: BetRepository
    /** A sport no other bet in the store has, so lists see only this test's. */
    sport: string
    /** A bet id no row has. */
    missingId: number
}

export function betRepositoryContract(
    name: string,
    setUp: () => Promise<BetContractFixture>,
): void {
    describe(`${name}: BetRepository contract`, () => {
        let f: BetContractFixture
        const draft = (fields: Record<string, unknown> = {}): BetDraft =>
            draftBet(
                {
                    sport: f.sport,
                    event: 'Lakers @ Celtics',
                    market: 'moneyline',
                    selection: 'Celtics',
                    oddsAmerican: -110,
                    stake: 50,
                    source: 'INTUITION',
                    ...fields,
                },
                new Date('2026-12-01T12:00:00.000Z'),
            )

        beforeEach(async () => {
            f = await setUp()
        })

        it('logs a bet as pending and reads it back', async () => {
            const created = await f.repo.create(
                draft({
                    market: 'parlay',
                    legs: [
                        { event: 'A @ B', selection: 'A' },
                        { event: 'C @ D', selection: 'D', oddsAmerican: 120 },
                    ],
                }),
            )
            expect(created).toMatchObject({
                sport: f.sport,
                status: 'PENDING',
                payout: null,
                settledAt: null,
                book: 'DraftKings',
                placedAt: new Date('2026-12-01T12:00:00.000Z'),
                legs: [
                    { event: 'A @ B', selection: 'A' },
                    { event: 'C @ D', selection: 'D', oddsAmerican: 120 },
                ],
            })
            expect(await f.repo.get(created.id)).toEqual(created)
        })

        it('stores no legs as null', async () => {
            const created = await f.repo.create(draft())
            expect(created.legs).toBeNull()
        })

        it('updates only the fields given, settlement included', async () => {
            const { id } = await f.repo.create(draft({ notes: 'gut' }))
            const settledAt = new Date('2026-12-02T03:00:00.000Z')
            const updated = await f.repo.update(id, {
                closingOddsAmerican: -130 as any,
                status: 'WON',
                payout: 95.45,
                settledAt,
            })
            expect(updated).toMatchObject({
                notes: 'gut',
                closingOddsAmerican: -130,
                status: 'WON',
                payout: 95.45,
                settledAt,
            })
        })

        it('lists newest placed first, filtered and paged', async () => {
            const at = (day: number) => ({
                placedAt: new Date(`2026-12-0${day}T12:00:00.000Z`),
            })
            const a = await f.repo.create(
                draft({ ...at(1), source: 'AI_ASSISTED' }),
            )
            const b = await f.repo.create(draft({ ...at(3), market: 'total' }))
            const c = await f.repo.create(draft(at(2)))

            const ids = (bets: { id: number }[]) => bets.map((bet) => bet.id)
            const mine = { sport: f.sport }
            expect(ids(await f.repo.list(mine))).toEqual([b.id, c.id, a.id])
            expect(
                ids(await f.repo.list(mine, { limit: 1, offset: 1 })),
            ).toEqual([c.id])
            expect(
                ids(await f.repo.list({ ...mine, source: 'AI_ASSISTED' })),
            ).toEqual([a.id])
            expect(
                ids(await f.repo.list({ ...mine, market: 'total' })),
            ).toEqual([b.id])
            expect(
                ids(
                    await f.repo.list({
                        ...mine,
                        placedFrom: new Date('2026-12-02T00:00:00.000Z'),
                        placedTo: new Date('2026-12-02T23:59:59.000Z'),
                    }),
                ),
            ).toEqual([c.id])

            await f.repo.update(c.id, { status: 'LOST', payout: 0 })
            expect(ids(await f.repo.list({ ...mine, status: 'LOST' }))).toEqual(
                [c.id],
            )
        })

        it('deletes a bet and hands it back', async () => {
            const created = await f.repo.create(draft())
            expect((await f.repo.delete(created.id)).id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toThrow(NotFoundError)
        })

        it('reports a missing bet as not found', async () => {
            for (const attempt of [
                () => f.repo.get(f.missingId),
                () => f.repo.update(f.missingId, { notes: 'x' }),
                () => f.repo.delete(f.missingId),
            ]) {
                await expect(attempt()).rejects.toThrow(NotFoundError)
                await expect(attempt()).rejects.toThrow('Bet not found')
            }
        })
    })
}
