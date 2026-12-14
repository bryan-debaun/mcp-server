// How routes reach the use cases: each Express app carries its `Services` in
// `app.locals`, set once when the app is built. Route definitions stay static
// (they register themselves in the OpenAPI registry), and a test builds an app
// with in-memory adapters instead of mocking modules.

import type { Application, Request } from 'express'
import type { Services } from '../composition'
import { DomainError, type ErrorCode } from '../domain/errors'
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
 * The HTTP status for each error code: the one table (#208). A `Record`, so a
 * new code doesn't compile until it has a status. A conflict stays 400 as the
 * routes have always answered it; a state that forbids the action is 409.
 */
export const HTTP_STATUS_BY_CODE: Readonly<Record<ErrorCode, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    CONFLICT: 400,
    INVALID_STATE: 409,
    EXPIRED: 410,
    QUOTA_EXCEEDED: 429,
    SOURCE_UNAVAILABLE: 503,
    UNAVAILABLE: 503,
}

/**
 * Translate a domain error into an HTTP error, by its code. Anything else
 * passes through to the global handler unchanged.
 */
export function toHttpError(err: unknown): unknown {
    if (!(err instanceof DomainError)) return err
    return httpError(HTTP_STATUS_BY_CODE[err.code], err.message)
}
