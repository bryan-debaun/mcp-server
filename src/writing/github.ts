// The manuscript's repository, through the GitHub API.
//
// Two rules hold here. Nothing writes to `main`: the branch is never a
// parameter, and `refuseOtherWrites` checks every request Octokit is about to
// send, because the contents endpoint writes to the default branch when it is
// given none. And nothing logs the manuscript: only a status and a route.

import { Octokit } from '@octokit/rest'
import {
    ConflictError,
    NotFoundError,
    SourceUnavailableError,
} from '../domain/errors'
import {
    isMarkdown,
    MAIN_BRANCH,
    type ManuscriptFile,
    SUGGESTIONS_BRANCH,
} from '../domain/writing/manuscript'
import { logger } from '../logger'

export interface Proposal {
    commit: string
    /** The commit message: why the edit was proposed. */
    reason: string
    proposedAt: string | null
    url: string
}

export interface ProposedChange {
    path: string
    additions: number
    deletions: number
    /** The unified diff; null when GitHub leaves it out as too large. */
    diff: string | null
}

export interface Proposals {
    /** Oldest first. */
    proposals: Proposal[]
    /** What they add up to, against `main`. */
    changes: ProposedChange[]
    /** Where to review them. */
    url: string
}

export interface Manuscript {
    /** The Markdown files on `main`. */
    listFiles(): Promise<ManuscriptFile[]>
    /** One file on `main`. */
    readFile(path: string): Promise<string>
    /** Every Markdown file on `main`. */
    readAll(): Promise<Array<{ path: string; text: string }>>
    /** Merges `main` into the suggestions branch. */
    updateSuggestions(): Promise<void>
    /** One file as the suggestions branch has it, and the version it is. */
    readSuggested(path: string): Promise<{ text: string; sha: string }>
    /** Commits a file to the suggestions branch, over the version `sha`. */
    writeSuggested(file: {
        path: string
        text: string
        sha: string
        reason: string
    }): Promise<{ commit: string; url: string }>
    /** What the suggestions branch has that `main` doesn't. */
    proposals(): Promise<Proposals>
}

export interface GitHubManuscriptOptions {
    /** `owner/name`. */
    repository: string
    token: string
    fetch?: typeof fetch
    timeoutMs?: number
}

/** The only writes there are, and the parameter that names their branch. */
const WRITES: Record<string, string> = {
    'PUT /repos/{owner}/{repo}/contents/{path}': 'branch',
    'POST /repos/{owner}/{repo}/merges': 'base',
}

/** Throws on any write but one of `WRITES` to the suggestions branch. */
export function refuseOtherWrites(request: {
    method: string
    url: string
    [parameter: string]: unknown
}): void {
    if (request.method === 'GET') return
    const route = `${request.method} ${request.url}`
    const parameter = WRITES[route]
    if (!parameter || request[parameter] !== SUGGESTIONS_BRANCH) {
        throw new Error(
            `Refused: ${route} does not write to ${SUGGESTIONS_BRANCH}`,
        )
    }
}

const statusOf = (error: unknown) =>
    error instanceof Error && 'status' in error
        ? (error.status as number)
        : undefined

export function createGitHubManuscript(
    options: GitHubManuscriptOptions,
): Manuscript {
    const { repository, token, fetch: doFetch = fetch } = options
    const timeoutMs = options.timeoutMs ?? 10_000
    const [owner, repo] = repository.split('/')
    const at = { owner, repo }

    // Octokit's own log lines name the files, so they go nowhere.
    const silent = () => undefined
    const octokit = new Octokit({
        auth: token,
        userAgent: 'bad-mcp',
        log: { debug: silent, info: silent, warn: silent, error: silent },
        request: {
            fetch: (url: string, init: RequestInit) =>
                doFetch(url, {
                    ...init,
                    signal: AbortSignal.timeout(timeoutMs),
                }),
        },
    })
    octokit.hook.before('request', refuseOtherWrites)

    /**
     * Runs a request, turning GitHub's refusals into domain errors. `known`
     * gives the statuses that mean something particular to this request.
     */
    async function ask<T>(
        what: string,
        request: () => Promise<{ data: T }>,
        known: Record<number, () => Error> = {},
    ): Promise<T> {
        try {
            return (await request()).data
        } catch (error) {
            const status = statusOf(error)
            // Not GitHub's answer: a bug, or the guard above.
            if (status === undefined) throw error
            if (known[status]) throw known[status]()
            logger.warn('writing: GitHub refused', { what, status })
            throw new SourceUnavailableError(
                status === 401 || status === 403
                    ? 'GitHub refused the writing token: expired, missing a permission, or rate limited'
                    : 'GitHub is unavailable',
            )
        }
    }

    // GitHub answers 404, not 403, for a repository a token can't see.
    const noRepository = () =>
        new SourceUnavailableError(
            `The writing repository, or one of its branches (${MAIN_BRANCH}, ${SUGGESTIONS_BRANCH}), is missing or not open to the token`,
        )

    async function tree() {
        const data = await ask(
            'list files',
            () =>
                octokit.rest.git.getTree({
                    ...at,
                    tree_sha: MAIN_BRANCH,
                    recursive: 'true',
                }),
            { 404: noRepository },
        )
        if (data.truncated) {
            throw new SourceUnavailableError(
                'The writing repository is too large for GitHub to list whole',
            )
        }
        return data.tree.filter((e) => e.type === 'blob' && isMarkdown(e.path))
    }

    async function contents(path: string, ref: string) {
        const data = await ask(
            'read file',
            () => octokit.rest.repos.getContent({ ...at, path, ref }),
            { 404: () => new NotFoundError('File', path) },
        )
        if (Array.isArray(data) || data.type !== 'file') {
            throw new NotFoundError('File', path)
        }
        // Over 1 MB GitHub leaves the content out, which would read as empty.
        if (data.encoding !== 'base64') {
            throw new SourceUnavailableError('The file is too large to read')
        }
        return { text: decode(data.content), sha: data.sha }
    }

    return {
        async listFiles() {
            return (await tree()).map((e) => ({
                path: e.path,
                size: e.size ?? 0,
            }))
        },

        async readFile(path) {
            return (await contents(path, MAIN_BRANCH)).text
        },

        async readAll() {
            return Promise.all(
                (await tree()).map(async ({ path, sha }) => {
                    const blob = await ask('read blob', () =>
                        octokit.rest.git.getBlob({ ...at, file_sha: sha }),
                    )
                    return { path, text: decode(blob.content) }
                }),
            )
        },

        async updateSuggestions() {
            await ask(
                'update suggestions',
                () =>
                    octokit.rest.repos.merge({
                        ...at,
                        base: SUGGESTIONS_BRANCH,
                        head: MAIN_BRANCH,
                    }),
                {
                    404: noRepository,
                    409: () =>
                        new ConflictError(
                            `Earlier proposals on ${SUGGESTIONS_BRANCH} conflict with newer text on ${MAIN_BRANCH}. The author has to merge or discard them before anything new is proposed`,
                        ),
                },
            )
        },

        readSuggested: (path) => contents(path, SUGGESTIONS_BRANCH),

        async writeSuggested({ path, text, sha, reason }) {
            const { commit } = await ask(
                'write proposal',
                () =>
                    octokit.rest.repos.createOrUpdateFileContents({
                        ...at,
                        branch: SUGGESTIONS_BRANCH,
                        path,
                        sha,
                        message: reason,
                        content: Buffer.from(text, 'utf8').toString('base64'),
                    }),
                {
                    409: () =>
                        new ConflictError(
                            'The file changed while the edit was being proposed; nothing was written. Try again',
                        ),
                },
            )
            return { commit: commit.sha ?? '', url: commit.html_url ?? '' }
        },

        async proposals() {
            const data = await ask(
                'compare',
                () =>
                    octokit.rest.repos.compareCommitsWithBasehead({
                        ...at,
                        basehead: `${MAIN_BRANCH}...${SUGGESTIONS_BRANCH}`,
                    }),
                { 404: noRepository },
            )
            return {
                // A merge commit only brings `main` in; it proposes nothing.
                proposals: data.commits
                    .filter((c) => c.parents.length < 2)
                    .map((c) => ({
                        commit: c.sha,
                        reason: c.commit.message,
                        proposedAt: c.commit.committer?.date ?? null,
                        url: c.html_url,
                    })),
                changes: (data.files ?? []).map((f) => ({
                    path: f.filename,
                    additions: f.additions,
                    deletions: f.deletions,
                    diff: f.patch ?? null,
                })),
                url: data.html_url,
            }
        },
    }
}

const decode = (base64: string) =>
    Buffer.from(base64, 'base64').toString('utf8')
