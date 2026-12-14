// Domain errors. Adapters (HTTP routes, MCP tools) translate these by their
// `code`, never by matching message text, so a message can be reworded freely
// (#208). See ADR 0011, "Layering".
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

/** What kind of failure an error is, stable for callers to branch on. */
export const ERROR_CODES = [
    'VALIDATION',
    'NOT_FOUND',
    'CONFLICT',
    'INVALID_STATE',
    'EXPIRED',
    'QUOTA_EXCEEDED',
    'SOURCE_UNAVAILABLE',
    'UNAVAILABLE',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

/** Base class, so adapters can tell domain failures from programming errors. */
export abstract class DomainError extends Error {
    abstract readonly code: ErrorCode
    constructor(message: string) {
        super(message)
        this.name = new.target.name
    }
}

/**
 * The input breaks a rule: a rating outside 1-10, an empty title. Messages
 * start with "Invalid ".
 */
export class ValidationError extends DomainError {
    readonly code = 'VALIDATION'
}

/** The thing asked for does not exist. */
export class NotFoundError extends DomainError {
    constructor(entity: string, id: number | string) {
        super(`${entity} not found`)
        this.entity = entity
        this.id = id
    }
    readonly code = 'NOT_FOUND'
    readonly entity: string
    readonly id: number | string
}

/** The change would break a uniqueness rule, e.g. a second book with one ISBN. */
export class ConflictError extends DomainError {
    readonly code = 'CONFLICT'
}

/**
 * The action doesn't fit the thing's current state: approving a request that
 * was already denied, or downloading past the cap.
 */
export class InvalidStateError extends DomainError {
    readonly code = 'INVALID_STATE'
}

/** A time window has closed, e.g. an approval's download window. */
export class ExpiredError extends DomainError {
    readonly code = 'EXPIRED'
}

/** A rate limit is used up, e.g. a user's résumé requests for the month. */
export class QuotaExceededError extends DomainError {
    readonly code = 'QUOTA_EXCEEDED'
}

/**
 * An outside service (a catalog, an API) is down, refusing us, or not
 * configured here. Unlike `UnavailableError`, the database is fine.
 */
export class SourceUnavailableError extends DomainError {
    readonly code = 'SOURCE_UNAVAILABLE'
}

/**
 * The store can't be reached, or isn't configured. Distinct from an empty
 * result on purpose: "no books" and "no database" must never look the same.
 */
export class UnavailableError extends DomainError {
    readonly code = 'UNAVAILABLE'
    constructor(reason: string) {
        super(`Database unavailable: ${reason}`)
    }
}
