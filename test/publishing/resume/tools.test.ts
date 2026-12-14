import { beforeEach, describe, expect, it } from 'vitest'
import { createServices } from '../../../src/composition'
import { createMemoryResumeRepository } from '../../../src/publishing/resume/memory-repository'
import { registerResumeTools } from '../../../src/publishing/resume/tools'
import { type CallTool, connectTools } from '../../support/tool-harness'

// The résumé tools (#147) over the résumé use cases (#243), on an in-memory
// store: what they used to do against the database.
const NOW = new Date('2026-12-12T20:00:00.000Z')

let call: CallTool

beforeEach(async () => {
    call = await connectTools((server) =>
        registerResumeTools(
            server,
            createServices({
                clock: () => NOW,
                resume: createMemoryResumeRepository(() => NOW),
            }),
        ),
    )
})

const resume = {
    basics: {
        name: 'Bryan',
        label: 'Engineer',
        privateContact: { email: 'x@example.test', phone: '555' },
    },
    work: [{ name: 'Acme' }],
}

describe('resume tools — get-resume (private-contact stripping #147)', () => {
    it('is not found before a résumé is stored', async () => {
        expect(await call('get-resume', {})).toMatchObject({
            isError: true,
            data: 'Error: Résumé not found',
        })
    })

    it('strips basics.privateContact on a public read (default)', async () => {
        await call('update-resume', { document: resume })
        const { data } = await call('get-resume', {})
        expect(data).toEqual({
            document: {
                basics: { name: 'Bryan', label: 'Engineer' },
                work: [{ name: 'Acme' }],
            },
            updatedAt: NOW.toISOString(),
        })
    })

    it('does not change the stored document while stripping', async () => {
        await call('update-resume', { document: resume })
        await call('get-resume', {})
        const { data } = await call('get-resume', { includePrivate: true })
        expect(data.document.basics.privateContact).toEqual({
            email: 'x@example.test',
            phone: '555',
        })
    })
})

describe('resume tools — update-resume (replace + validation)', () => {
    it('stores a valid document and returns it whole', async () => {
        const { isError, data } = await call('update-resume', {
            document: resume,
        })
        expect(isError).toBe(false)
        expect(data).toEqual({ document: resume, updatedAt: NOW.toISOString() })
    })

    it('rejects a document missing basics.name', async () => {
        const res = await call('update-resume', { document: { basics: {} } })
        expect(res.isError).toBe(true)
        // The SDK checks the input schema before the use case runs, as it
        // does for every client.
        expect(res.data).toMatch(
            /Input validation error[\s\S]*basics[\s\S]*name/,
        )
    })

    it('rejects a document with a non-array work section', async () => {
        const res = await call('update-resume', {
            document: { basics: { name: 'B' }, work: 'nope' },
        })
        expect(res.isError).toBe(true)
        expect(res.data).toMatch(/Input validation error[\s\S]*work/)
    })
})
