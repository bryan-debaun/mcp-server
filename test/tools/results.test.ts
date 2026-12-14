import { describe, expect, it } from 'vitest'
import {
    ConflictError,
    ExpiredError,
    InvalidStateError,
    NotFoundError,
    QuotaExceededError,
    SourceUnavailableError,
    UnavailableError,
    ValidationError,
} from '../../src/domain/errors'
import {
    createErrorResult,
    createSuccessResult,
    errorCodeOf,
} from '../../src/tools/results'

describe('results', () => {
    describe('createSuccessResult', () => {
        it('should create result with string content', () => {
            const result = createSuccessResult('Hello world')

            expect(result.content).toHaveLength(1)
            expect(result.content[0]).toEqual({
                type: 'text',
                text: 'Hello world',
            })
            expect(result.isError).toBeUndefined()
        })

        it('should create result with JSON-stringified object', () => {
            const data = { foo: 'bar', count: 42 }
            const result = createSuccessResult(data)

            expect(result.content).toHaveLength(1)
            expect(result.content[0]).toEqual({
                type: 'text',
                text: JSON.stringify(data, null, 2),
            })
        })
    })

    describe('createErrorResult (#208)', () => {
        it('says the message in text and the code in structured content', () => {
            const result = createErrorResult(new NotFoundError('Book', 7))
            expect(result).toEqual({
                content: [{ type: 'text', text: 'Error: Book not found' }],
                structuredContent: {
                    error: { code: 'NOT_FOUND', message: 'Book not found' },
                },
                isError: true,
            })
        })

        it.each([
            [new ValidationError('Invalid x'), 'VALIDATION'],
            [new NotFoundError('Book', 1), 'NOT_FOUND'],
            [new ConflictError('taken'), 'CONFLICT'],
            [new InvalidStateError('no'), 'INVALID_STATE'],
            [new ExpiredError('late'), 'EXPIRED'],
            [new QuotaExceededError('spent'), 'QUOTA_EXCEEDED'],
            [new SourceUnavailableError('down'), 'SOURCE_UNAVAILABLE'],
            [new UnavailableError('down'), 'UNAVAILABLE'],
        ])('codes %s as %s', (error, code) => {
            expect(errorCodeOf(error)).toBe(code)
            expect(
                (createErrorResult(error).structuredContent as any).error.code,
            ).toBe(code)
        })

        it('codes anything else INTERNAL, whatever it says', () => {
            expect(errorCodeOf(new Error('Book not found'))).toBe('INTERNAL')
            const result = createErrorResult('Something went wrong')
            expect(result.content[0]).toEqual({
                type: 'text',
                text: 'Error: Something went wrong',
            })
            expect(result.structuredContent).toEqual({
                error: { code: 'INTERNAL', message: 'Something went wrong' },
            })
        })
    })
})
