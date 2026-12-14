// How the lookups call an outside catalog: one client per source, with the
// source's pace, a timeout, one retry when the connection drops, and errors
// in the domain's terms. Sources hand it a `fetch`, so tests replay
// recorded responses instead of calling out.

import { NotFoundError, SourceUnavailableError } from '../domain/errors'
import { logger } from '../logger'

export type Fetch = typeof fetch

export type NotFound = { entity: string; id: string }

export interface UpstreamOptions {
    /** For messages: "TMDB". */
    name: string
    fetch?: Fetch
    /** The least time between two requests to this source. */
    minGapMs?: number
    timeoutMs?: number
    userAgent: string
    /** Waits between requests; tests pass one that doesn't. */
    sleep?: (ms: number) => Promise<void>
    /**
     * How many times to ask again, `busyRetryDelayMs` apart, when the source
     * answers 503 because it is busy. MusicBrainz sheds load this way, and
     * asks callers to back off and retry.
     */
    busyRetries?: number
    busyRetryDelayMs?: number
}

export interface Upstream {
    /**
     * The JSON at `url`. A 404 is a `NotFoundError` for `notFound` (the
     * entity and the id asked for); any other failure, a
     * `SourceUnavailableError`. A dropped connection is retried once.
     */
    json<T>(url: string, init?: RequestInit, notFound?: NotFound): Promise<T>
    /** Whether `url` answers 2xx (following redirects). Never throws. */
    exists(url: string): Promise<boolean>
}

/** The source answered, with a status that isn't a 2xx or a 404. */
export class UpstreamStatusError extends SourceUnavailableError {
    constructor(
        source: string,
        readonly status: number,
    ) {
        super(`${source} is unavailable`)
    }
}

const realSleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function createUpstream(options: UpstreamOptions): Upstream {
    const {
        name,
        fetch: doFetch = fetch,
        minGapMs = 0,
        timeoutMs = 8000,
        userAgent,
        sleep = realSleep,
        busyRetries = 0,
        busyRetryDelayMs = 1500,
    } = options

    // Requests to one source go out one after another, `minGapMs` apart.
    let queue: Promise<unknown> = Promise.resolve()
    let last = 0
    function paced<T>(run: () => Promise<T>): Promise<T> {
        const next = queue.then(async () => {
            const wait = last + minGapMs - Date.now()
            if (minGapMs > 0 && wait > 0) await sleep(wait)
            last = Date.now()
            return run()
        })
        queue = next.catch(() => undefined)
        return next
    }

    async function send(url: string, init: RequestInit = {}) {
        const request = () =>
            paced(() =>
                doFetch(url, {
                    ...init,
                    headers: {
                        Accept: 'application/json',
                        'User-Agent': userAgent,
                        ...(init.headers as Record<string, string>),
                    },
                    signal: AbortSignal.timeout(timeoutMs),
                }),
            )
        try {
            return await request()
        } catch (first) {
            // fetch throws a TypeError when the connection fails (TMDB resets
            // some, #285). Once more, then give up.
            if (!(first instanceof TypeError)) throw unavailable(first)
            try {
                return await request()
            } catch (second) {
                throw unavailable(second)
            }
        }
    }

    function unavailable(cause: unknown): SourceUnavailableError {
        logger.warn(`catalog lookup: ${name} unreachable`, {
            error: cause instanceof Error ? cause.message : String(cause),
        })
        return new SourceUnavailableError(`${name} is unavailable`)
    }

    return {
        async json<T>(url: string, init?: RequestInit, notFound?: NotFound) {
            let res = await send(url, init)
            for (let i = 0; i < busyRetries && res.status === 503; i++) {
                await sleep(busyRetryDelayMs)
                res = await send(url, init)
            }
            if (res.status === 404) {
                throw new NotFoundError(
                    notFound?.entity ?? 'Work',
                    notFound?.id ?? url,
                )
            }
            if (!res.ok) {
                logger.warn(`catalog lookup: ${name} answered ${res.status}`, {
                    url,
                })
                throw new UpstreamStatusError(name, res.status)
            }
            try {
                return (await res.json()) as T
            } catch (err) {
                throw unavailable(err)
            }
        },
        async exists(url: string) {
            try {
                const res = await paced(() =>
                    doFetch(url, {
                        method: 'HEAD',
                        headers: { 'User-Agent': userAgent },
                        signal: AbortSignal.timeout(timeoutMs),
                    }),
                )
                return res.ok
            } catch {
                return false
            }
        },
    }
}

/** A small in-memory cache: entries live `ttlMs`, the oldest go first. */
export function createTtlCache<T>(
    ttlMs: number,
    maxEntries = 500,
    now: () => number = Date.now,
) {
    const entries = new Map<string, { value: T; expires: number }>()
    return {
        async get(key: string, load: () => Promise<T>): Promise<T> {
            const hit = entries.get(key)
            if (hit && hit.expires > now()) return hit.value
            entries.delete(key)
            const value = await load()
            entries.set(key, { value, expires: now() + ttlMs })
            if (entries.size > maxEntries) {
                const oldest = entries.keys().next().value
                if (oldest !== undefined) entries.delete(oldest)
            }
            return value
        },
    }
}
