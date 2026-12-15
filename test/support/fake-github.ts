// Enough of GitHub for the manuscript: branches as maps of path to text, and
// the endpoints the adapter calls. Given to Octokit as its `fetch`, so the
// requests under test are the ones Octokit really makes.

import { createHash } from 'node:crypto'

const shaOf = (text: string) =>
    createHash('sha1').update(text).digest('hex').slice(0, 12)

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64')

export interface FakeGitHub {
    fetch: typeof fetch
    branches: Record<string, Record<string, string>>
    commits: Array<{ sha: string; message: string; parents: number }>
    /** `METHOD /path`, in order, decoded and without the repository. */
    requests: string[]
    /** Answer every request with this status. */
    failWith?: number
    /** Runs before each request is answered. */
    beforeRequest?: (request: string) => void
}

export function fakeGitHub(files: Record<string, string>): FakeGitHub {
    // What `main` was when the branches last met.
    let mergedMain = { ...files }

    const github: FakeGitHub = {
        branches: { main: { ...files }, 'claude/suggestions': { ...files } },
        commits: [],
        requests: [],
        fetch: async (input, init) => {
            const url = new URL(String(input))
            const path = decodeURIComponent(url.pathname).replace(
                '/repos/someone/somewhere',
                '',
            )
            const method = init?.method ?? 'GET'
            const request = `${method} ${path}`
            github.requests.push(request)
            github.beforeRequest?.(request)
            const body = init?.body ? JSON.parse(String(init.body)) : {}
            const { status, data } = github.failWith
                ? { status: github.failWith, data: { message: 'no' } }
                : answer(method, path, url.searchParams, body)
            return new Response(data ? JSON.stringify(data) : null, {
                status,
                headers: { 'content-type': 'application/json' },
            })
        },
    }

    function answer(
        method: string,
        path: string,
        query: URLSearchParams,
        body: any,
    ): { status: number; data?: unknown } {
        const { branches, commits } = github
        const notFound = { status: 404, data: { message: 'Not Found' } }

        if (path.startsWith('/git/trees/')) {
            const branch = branches[path.slice('/git/trees/'.length)]
            if (!branch) return notFound
            const tree = Object.entries(branch).map(([p, text]) => ({
                path: p,
                type: 'blob',
                sha: shaOf(text),
                size: Buffer.byteLength(text),
            }))
            return { status: 200, data: { truncated: false, tree } }
        }

        if (path.startsWith('/git/blobs/')) {
            const sha = path.slice('/git/blobs/'.length)
            const text = Object.values(branches)
                .flatMap((b) => Object.values(b))
                .find((t) => shaOf(t) === sha)
            if (text === undefined) return notFound
            return {
                status: 200,
                data: { content: b64(text), encoding: 'base64' },
            }
        }

        if (path.startsWith('/contents/')) {
            const file = path.slice('/contents/'.length)
            // As GitHub does: no branch means the default branch.
            const name: string =
                (method === 'GET' ? query.get('ref') : body.branch) ?? 'main'
            const branch = branches[name]
            const text = branch?.[file]
            if (text === undefined) return notFound
            if (method === 'GET') {
                return {
                    status: 200,
                    data: {
                        type: 'file',
                        encoding: 'base64',
                        content: b64(text),
                        sha: shaOf(text),
                    },
                }
            }
            if (body.sha !== shaOf(text)) {
                return { status: 409, data: { message: 'does not match' } }
            }
            branch[file] = Buffer.from(body.content, 'base64').toString('utf8')
            const sha = `c${commits.length + 1}`
            commits.push({ sha, message: body.message, parents: 1 })
            return {
                status: 200,
                data: { commit: { sha, html_url: `https://gh.test/${sha}` } },
            }
        }

        if (path === '/merges') {
            const base = branches[body.base]
            const head = branches[body.head]
            if (!base || !head) return notFound
            const changed = Object.keys(head).filter(
                (p) => head[p] !== mergedMain[p],
            )
            if (changed.length === 0) return { status: 204 }
            // By file, where git goes by line: coarser, but a conflict is one.
            if (changed.some((p) => base[p] !== mergedMain[p])) {
                return { status: 409, data: { message: 'Merge conflict' } }
            }
            for (const p of changed) base[p] = head[p]
            mergedMain = { ...head }
            const sha = `c${commits.length + 1}`
            commits.push({ sha, message: 'Merge main', parents: 2 })
            return { status: 201, data: { sha } }
        }

        if (path === '/compare/main...claude/suggestions') {
            const { main, 'claude/suggestions': suggested } = branches
            if (!suggested) return notFound
            return {
                status: 200,
                data: {
                    html_url: 'https://gh.test/compare',
                    commits: commits.map((c) => ({
                        sha: c.sha,
                        html_url: `https://gh.test/${c.sha}`,
                        parents: Array(c.parents).fill({}),
                        commit: {
                            message: c.message,
                            committer: { date: '2026-01-01T00:00:00Z' },
                        },
                    })),
                    files: Object.keys(suggested)
                        .filter((p) => suggested[p] !== main[p])
                        .map((p) => ({
                            filename: p,
                            additions: 1,
                            deletions: 1,
                            patch: `-${main[p]}\n+${suggested[p]}`,
                        })),
                },
            }
        }
        throw new Error(`fake GitHub: no answer for ${method} ${path}`)
    }

    return github
}
