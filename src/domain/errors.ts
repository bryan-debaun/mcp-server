// Domain errors. Adapters (HTTP routes, MCP tools) translate these by class,
// not by matching message text. See ADR 0011, "Layering".
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

/** Base class, so adapters can tell domain failures from programming errors. */
export abstract class DomainError extends Error {
    constructor(message: string) {
        super(message)
        this.name = new.target.name
    }
}

/**
 * The input breaks a rule: a rating outside 1-10, an empty title. Messages
 * start with "Invalid ".
 */
export class ValidationError extends DomainError {}

/** The thing asked for does not exist. */
export class NotFoundError extends DomainError {
    constructor(entity: string, id: number | string) {
        super(`${entity} not found`)
        this.entity = entity
        this.id = id
    }
    readonly entity: string
    readonly id: number | string
}

/** The change would break a uniqueness rule, e.g. a second book with one ISBN. */
export class ConflictError extends DomainError {}

/**
 * The action doesn't fit the thing's current state: approving a request that
 * was already denied, or downloading past the cap.
 */
export class InvalidStateError extends DomainError {}

/** A time window has closed, e.g. an approval's download window. */
export class ExpiredError extends DomainError {}

/** A rate limit is used up, e.g. a user's résumé requests for the month. */
export class QuotaExceededError extends DomainError {}

/**
 * An outside service (a catalog, an API) is down, refusing us, or not
 * configured here. Unlike `UnavailableError`, the database is fine.
 */
export class SourceUnavailableError extends DomainError {}

/**
 * The store can't be reached, or isn't configured. Distinct from an empty
 * result on purpose: "no books" and "no database" must never look the same.
 */
export class UnavailableError extends DomainError {
    constructor(reason: string) {
        super(`Database unavailable: ${reason}`)
    }
}
