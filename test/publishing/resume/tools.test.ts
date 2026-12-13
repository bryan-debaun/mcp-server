import { beforeEach, describe, expect, it } from 'vitest'
import { createServices } from '../../../src/composition'
import { createMemoryResumeRepository } from '../../../src/publishing/resume/memory-repository'
import { registerResumeTools } from '../../../src/publishing/resume/tools'

// The résumé tools (#147) over the résumé use cases (#243), on an in-memory
// store: what they used to do against the database.
const NOW = new Date('2026-12-12T20:00:00.000Z')

type Handler = (args: any) => Promise<any>
let handlers: Map<string, Handler>

beforeEach(() => {
    handlers = new Map()
    const server: any = {
        registerTool: (name: string, _cfg: unknown, handler: Handler) =>
            handlers.set(name, handler),
    }
    registerResumeTools(
        server,
        createServices({
            clock: () => NOW,
            resume: createMemoryResumeRepository(() => NOW),
        }),
    )
})

async function call(name: string, args: object) {
    const res = await handlers.get(name)!(args)
    const text: string = res.content[0].text
    return {
        isError: !!res.isError,
        data: res.isError ? text : JSON.parse(text),
    }
}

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
        expect(await call('get-resume', {})).toEqual({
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
        expect(res.data).toMatch(/Invalid resume document: basics\.name/)
    })

    it('rejects a document with a non-array work section', async () => {
        const res = await call('update-resume', {
            document: { basics: { name: 'B' }, work: 'nope' },
        })
        expect(res.isError).toBe(true)
        expect(res.data).toMatch(/Invalid resume document: work/)
    })
})
