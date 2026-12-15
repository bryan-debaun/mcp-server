// The writing tools as a client calls them, through the real Octokit to a
// fake GitHub.

import { beforeEach, describe, expect, it } from 'vitest'
import { createServices } from '../../src/composition'
import { systemClock } from '../../src/domain/catalog-repository'
import {
    createGitHubManuscript,
    type Manuscript,
    refuseOtherWrites,
} from '../../src/writing/github'
import { registerWritingTools } from '../../src/writing/tools'
import { type FakeGitHub, fakeGitHub } from '../support/fake-github'
import { type CallTool, connectTools } from '../support/tool-harness'

const ONE = 'A Book/Part One.md'
const TWO = 'A Book/Part Two.md'
const FILES = {
    [ONE]: 'The sea was calm.\n\nIt’s a naïve sea.\n',
    [TWO]: 'The harbour was empty.\n',
    '.gitignore': 'sea',
}

let github: FakeGitHub
let call: CallTool

const toolsFor = (manuscript: Manuscript | null) =>
    connectTools((server) =>
        registerWritingTools(
            server,
            createServices({ clock: systemClock, manuscript }),
        ),
    )

const propose = (over: Record<string, unknown> = {}) =>
    call('propose-writing-edit', {
        path: ONE,
        find: 'calm',
        replace: 'flat',
        reason: 'Plainer.',
        ...over,
    })

beforeEach(async () => {
    github = fakeGitHub(FILES)
    call = await toolsFor(
        createGitHubManuscript({
            repository: 'someone/somewhere',
            token: 't',
            fetch: github.fetch,
        }),
    )
})

describe('reading', () => {
    it('lists the Markdown files', async () => {
        const { data } = await call('list-writing-files')
        expect(data.files.map((f: any) => f.path)).toEqual([ONE, TWO])
    })

    it('reads a file from main, not its proposals', async () => {
        await propose()
        const { data } = await call('read-writing-file', { path: ONE })
        expect(data).toEqual({ path: ONE, text: FILES[ONE] })
    })

    it('sees a change on main at once', async () => {
        github.branches.main[TWO] = 'The harbour was full.\n'
        const { data } = await call('read-writing-file', { path: TWO })
        expect(data.text).toBe('The harbour was full.\n')
    })

    it('answers NOT_FOUND for a file that is not there', async () => {
        const res = await call('read-writing-file', { path: 'No.md' })
        expect(res.code).toBe('NOT_FOUND')
    })

    it('asks GitHub nothing for a path outside the manuscript', async () => {
        const res = await call('read-writing-file', { path: '../x.md' })
        expect(res.code).toBe('VALIDATION')
        expect(github.requests).toEqual([])
    })

    it('searches the Markdown files, counting what the limit leaves out', async () => {
        const all = await call('search-writing', { query: 'SEA' })
        expect(all.data.matches.map((m: any) => [m.path, m.line])).toEqual([
            [ONE, 1],
            [ONE, 3],
        ])
        const { data } = await call('search-writing', {
            query: 'sea',
            limit: 1,
        })
        expect(data.matches).toHaveLength(1)
        expect(data.total).toBe(2)
    })
})

describe('proposing', () => {
    it('commits to the suggestions branch, with the reason, and leaves main alone', async () => {
        const { data } = await propose()
        expect(data).toEqual({
            path: ONE,
            branch: 'claude/suggestions',
            commit: 'c1',
            url: 'https://gh.test/c1',
        })
        expect(github.branches['claude/suggestions'][ONE]).toBe(
            'The sea was flat.\n\nIt’s a naïve sea.\n',
        )
        expect(github.commits[0].message).toBe('Plainer.')
        expect(github.branches.main).toEqual(FILES)
    })

    it("edits the author's latest text, keeping it", async () => {
        github.branches.main[ONE] = 'New opening. The sea was calm.\n'
        await propose()
        expect(github.branches['claude/suggestions'][ONE]).toBe(
            'New opening. The sea was flat.\n',
        )
    })

    it('builds on earlier proposals, even when asked for several at once', async () => {
        const results = await Promise.all([
            propose(),
            propose({ find: 'The sea', replace: 'The water' }),
            propose({ find: 'naïve', replace: 'young' }),
        ])
        expect(results.map((r) => r.isError)).toEqual([false, false, false])
        expect(github.branches['claude/suggestions'][ONE]).toBe(
            'The water was flat.\n\nIt’s a young sea.\n',
        )
    })

    it('carries on after a proposal that failed', async () => {
        const [bad, good] = await Promise.all([
            propose({ find: 'absent' }),
            propose(),
        ])
        expect(bad.code).toBe('VALIDATION')
        expect(good.isError).toBe(false)
    })

    it('writes nothing when earlier proposals conflict with main', async () => {
        await propose()
        github.branches.main[ONE] = 'The sea was rough.\n'
        const res = await propose({ path: TWO, find: 'empty', replace: 'bare' })
        expect(res.code).toBe('CONFLICT')
        expect(github.commits).toHaveLength(1)
    })

    it('writes nothing when the file changes under it', async () => {
        github.beforeRequest = (request) => {
            if (request.startsWith('PUT')) {
                github.branches['claude/suggestions'][ONE] = 'Someone else.'
            }
        }
        expect((await propose()).code).toBe('CONFLICT')
        expect(github.commits).toEqual([])
    })

    it('needs a reason', async () => {
        expect((await propose({ reason: '  ' })).isError).toBe(true)
        expect(github.requests).toEqual([])
    })
})

describe('listing proposals', () => {
    it('gives each reason and the combined change, without merges of main', async () => {
        await propose()
        github.branches.main[TWO] = 'The harbour was full.\n'
        await propose({ find: 'naïve', replace: 'young', reason: 'Clearer.' })

        const { data } = await call('list-writing-proposals')
        expect(data.proposals.map((p: any) => p.reason)).toEqual([
            'Plainer.',
            'Clearer.',
        ])
        expect(data.changes.map((c: any) => c.path)).toEqual([ONE])
        expect(data.changes[0].diff).toContain('young')
    })

    it('is empty when nothing is proposed', async () => {
        const { data } = await call('list-writing-proposals')
        expect(data).toMatchObject({ proposals: [], changes: [] })
    })
})

describe('never writing to main', () => {
    const contents = '/repos/{owner}/{repo}/contents/{path}'
    const merges = '/repos/{owner}/{repo}/merges'

    it('makes two writes for a proposal, the merge and the commit', async () => {
        github.branches.main[TWO] = 'Newer.\n'
        await propose()
        expect(github.requests.filter((r) => !r.startsWith('GET '))).toEqual([
            'POST /merges',
            `PUT /contents/${ONE}`,
        ])
    })

    it.each([
        ['a file on main', 'PUT', contents, { branch: 'main' }],
        ['a file on no branch, so the default', 'PUT', contents, {}],
        ['a merge into main', 'POST', merges, { base: 'main' }],
        ['a deletion', 'DELETE', contents, { branch: 'claude/suggestions' }],
        [
            'a moved branch',
            'PATCH',
            '/repos/{owner}/{repo}/git/refs/{ref}',
            { ref: 'heads/main' },
        ],
    ])('refuses %s', (_, method, url, parameters) => {
        expect(() => refuseOtherWrites({ method, url, ...parameters })).toThrow(
            /Refused/,
        )
    })
})

describe('when GitHub is no help', () => {
    it.each([401, 403, 500])('says so on a %i', async (status) => {
        github.failWith = status
        expect((await propose()).code).toBe('SOURCE_UNAVAILABLE')
        expect((await call('list-writing-files')).code).toBe(
            'SOURCE_UNAVAILABLE',
        )
    })

    it('says so when the suggestions branch is gone', async () => {
        delete github.branches['claude/suggestions']
        const res = await propose()
        expect(res.code).toBe('SOURCE_UNAVAILABLE')
        expect(res.data).toContain('claude/suggestions')
    })

    it('says so when it is not configured', async () => {
        call = await toolsFor(null)
        expect((await call('list-writing-files')).code).toBe(
            'SOURCE_UNAVAILABLE',
        )
    })
})
