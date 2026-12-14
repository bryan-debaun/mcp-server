import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
    ConflictError,
    DomainError,
    ERROR_CODES,
    ExpiredError,
    InvalidStateError,
    NotFoundError,
    QuotaExceededError,
    SourceUnavailableError,
    UnavailableError,
    ValidationError,
} from '../../src/domain/errors'
import { HTTP_STATUS_BY_CODE, toHttpError } from '../../src/http/services'
import { defineRoute, registerZodRoutes } from '../../src/http/zod-route'

// Error codes and their HTTP statuses (#208): a route answers by the error's
// class, through its code, whatever the message says.

const cases: [DomainError, string, number][] = [
    [
        new ValidationError('Invalid title: must not be empty'),
        'VALIDATION',
        400,
    ],
    [new NotFoundError('Book', 7), 'NOT_FOUND', 404],
    [new ConflictError('ISBN already exists'), 'CONFLICT', 400],
    [
        new InvalidStateError('Cannot approve a request that is DENIED'),
        'INVALID_STATE',
        409,
    ],
    [new ExpiredError('Download window has expired'), 'EXPIRED', 410],
    [
        new QuotaExceededError('Monthly request limit reached'),
        'QUOTA_EXCEEDED',
        429,
    ],
    [
        new SourceUnavailableError('TMDB is unavailable'),
        'SOURCE_UNAVAILABLE',
        503,
    ],
    [new UnavailableError('no DATABASE_URL'), 'UNAVAILABLE', 503],
]

let thrown: unknown
const app = express()
registerZodRoutes(app, [
    defineRoute({
        method: 'get',
        path: '/error-codes-208',
        operationId: 'ErrorCodes208',
        summary: 'Throws whatever the test set',
        tags: ['ErrorCodesTest'],
        security: [],
        success: { status: 200, description: 'never', schema: z.object({}) },
        handler: async () => {
            throw thrown
        },
    }),
])
// Same shape as the global handler in src/http/server.ts.
app.use((err: any, _req: any, res: any, _next: any) => {
    res.status(err?.status || 500).json({ error: err?.message ?? 'error' })
})

describe('error codes (#208)', () => {
    it('gives every code a status', () => {
        expect(Object.keys(HTTP_STATUS_BY_CODE).sort()).toEqual(
            [...ERROR_CODES].sort(),
        )
        // And every code a class that carries it.
        expect(cases.map(([, code]) => code).sort()).toEqual(
            [...ERROR_CODES].sort(),
        )
    })

    it.each(cases)('%s is %s, answered %i', async (error, code, status) => {
        expect(error.code).toBe(code)
        thrown = error
        const res = await request(app).get('/error-codes-208')
        expect(res.status).toBe(status)
        expect(res.body).toEqual({ error: error.message })
    })

    it('reads the class, never the message', async () => {
        // Words that string matching once keyed on, in the wrong class.
        thrown = new ValidationError(
            'Invalid id: book not found, cannot proceed',
        )
        expect((await request(app).get('/error-codes-208')).status).toBe(400)
        thrown = new NotFoundError('Download window has expired', 1)
        expect((await request(app).get('/error-codes-208')).status).toBe(404)
    })

    it('leaves anything that is not a domain error to the global handler', async () => {
        const bug = new Error('not found')
        expect(toHttpError(bug)).toBe(bug)
        thrown = bug
        expect((await request(app).get('/error-codes-208')).status).toBe(500)
    })
})
