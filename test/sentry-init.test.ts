import { describe, expect, it, vi } from 'vitest'

const init = vi.fn()
vi.mock('@sentry/node', () => ({
    init: (options: unknown) => init(options),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    addBreadcrumb: vi.fn(),
    flush: vi.fn(),
}))
vi.mock('../src/config', () => ({
    config: {
        sentry: {
            dsn: 'https://public@example.invalid/1',
            environment: 'test',
            release: undefined,
            tracesSampleRate: 0,
        },
    },
}))

import { initSentry } from '../src/sentry'

describe('initSentry data collection', () => {
    it('turns off every category of request and user data', () => {
        initSentry()
        expect(init).toHaveBeenCalledTimes(1)
        const { dataCollection } = init.mock.calls[0][0]
        expect(dataCollection).toEqual({
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            httpBodies: [],
            urlQueryParams: false,
            graphQL: { document: false, variables: false },
            genAI: { inputs: false, outputs: false },
            mcp: { inputs: false, outputs: false },
            databaseQueryData: false,
            queues: false,
            stackFrameVariables: false,
            frameContextLines: 5,
        })
    })
})
