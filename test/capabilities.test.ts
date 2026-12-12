import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/logger', () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

import {
    capabilitySummary,
    logCapabilityWarnings,
    resolveCapabilities,
} from '../src/capabilities'
import { config } from '../src/config'
import { logger } from '../src/logger'

const mockWarn = logger.warn as unknown as ReturnType<typeof vi.fn>

const ORIGINAL = {
    databaseUrl: config.database.url,
    spotifyEnabled: config.spotify.enabled,
    oddsEnabled: config.odds.enabled,
    sentryDsn: config.sentry.dsn,
}

/** Configure every capability so tests can turn exactly one off. */
function enableAll() {
    ;(config as any).database.url = 'postgres://example'
    ;(config as any).spotify.enabled = true
    ;(config as any).odds.enabled = true
    ;(config as any).sentry.dsn = 'https://key@sentry.example/1'
}

afterEach(() => {
    ;(config as any).database.url = ORIGINAL.databaseUrl
    ;(config as any).spotify.enabled = ORIGINAL.spotifyEnabled
    ;(config as any).odds.enabled = ORIGINAL.oddsEnabled
    ;(config as any).sentry.dsn = ORIGINAL.sentryDsn
    mockWarn.mockReset()
})

describe('resolveCapabilities', () => {
    it('reports odds as disabled when ODDS_API_KEY is unset (#155)', () => {
        enableAll()
        ;(config as any).odds.enabled = false
        const odds = resolveCapabilities().find((c) => c.name === 'odds')
        expect(odds).toMatchObject({
            enabled: false,
            requires: 'ODDS_API_KEY',
        })
    })

    it('reports odds as enabled when ODDS_API_KEY is set', () => {
        enableAll()
        const odds = resolveCapabilities().find((c) => c.name === 'odds')
        expect(odds?.enabled).toBe(true)
    })

    it('summarises every capability as a name -> boolean map', () => {
        enableAll()
        expect(capabilitySummary()).toEqual({
            database: true,
            spotify: true,
            odds: true,
            sentry: true,
        })
    })
})

describe('logCapabilityWarnings', () => {
    it('warns once for ODDS_API_KEY, naming the var and the impact', () => {
        enableAll()
        ;(config as any).odds.enabled = false

        logCapabilityWarnings()

        expect(mockWarn).toHaveBeenCalledTimes(1)
        const [message] = mockWarn.mock.calls[0]
        expect(message).toContain('ODDS_API_KEY')
        expect(message).toContain('odds')
        expect(message).toContain('fail at call time')
    })

    it('stays silent when everything is configured', () => {
        enableAll()
        logCapabilityWarnings()
        expect(mockWarn).not.toHaveBeenCalled()
    })

    it('warns for each unconfigured capability independently', () => {
        enableAll()
        ;(config as any).odds.enabled = false
        ;(config as any).sentry.dsn = undefined

        logCapabilityWarnings()

        expect(mockWarn).toHaveBeenCalledTimes(2)
    })

    it('uses warn, never error — logger.error is bridged to Sentry', () => {
        enableAll()
        ;(config as any).odds.enabled = false
        logCapabilityWarnings()
        expect(logger.error).not.toHaveBeenCalled()
    })
})
