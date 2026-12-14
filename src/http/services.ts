// How routes reach the use cases: each Express app carries its `Services` in
// `app.locals`, set once when the app is built. Route definitions stay static
// (they register themselves in the OpenAPI registry), and a test builds an app
// with in-memory adapters instead of mocking modules.

import type { Application, Request } from 'express'
import type { Services } from '../composition'
import {
    ConflictError,
    DomainError,
    ExpiredError,
    InvalidStateError,
    NotFoundError,
    QuotaExceededError,
    SourceUnavailableError,
    UnavailableError,
    ValidationError,
} from '../domain/errors'
import { httpError } from './http-error'

export function installServices(app: Application, services: Services): void {
    app.locals.services = services
}

export function servicesOf(req: Request): Services {
    const services = req.app.locals.services as Services | undefined
    if (!services) {
        throw new Error('services are not installed on this Express app')
    }
    return services
}

/**
 * Translate a domain error into an HTTP error. Anything else passes through
 * to the global handler unchanged.
 *
 * A conflict is 400, not 409, because the books contract has always answered
 * a duplicate ISBN with 400; changing it would be a contract change.
 */
export function toHttpError(err: unknown): unknown {
    if (!(err instanceof DomainError)) return err
    if (err instanceof ValidationError) return httpError(400, err.message)
    if (err instanceof NotFoundError) return httpError(404, err.message)
    if (err instanceof ConflictError) return httpError(400, err.message)
    if (err instanceof InvalidStateError) return httpError(409, err.message)
    if (err instanceof ExpiredError) return httpError(410, err.message)
    if (err instanceof QuotaExceededError) return httpError(429, err.message)
    if (err instanceof UnavailableError) return httpError(503, err.message)
    if (err instanceof SourceUnavailableError) {
        return httpError(503, err.message)
    }
    return err
}
