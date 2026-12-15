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
    tmdbEnabled: config.catalog.tmdbEnabled,
    igdbEnabled: config.catalog.igdbEnabled,
    instagramEnabled: config.instagram.enabled,
    writingEnabled: config.writing.enabled,
}

/** Configure every capability so tests can turn exactly one off. */
function enableAll() {
    ;(config as any).database.url = 'postgres://example'
    ;(config as any).spotify.enabled = true
    ;(config as any).odds.enabled = true
    ;(config as any).sentry.dsn = 'https://key@sentry.example/1'
    ;(config as any).catalog.tmdbEnabled = true
    ;(config as any).catalog.igdbEnabled = true
    ;(config as any).instagram.enabled = true
    ;(config as any).writing.enabled = true
}

afterEach(() => {
    ;(config as any).database.url = ORIGINAL.databaseUrl
    ;(config as any).spotify.enabled = ORIGINAL.spotifyEnabled
    ;(config as any).odds.enabled = ORIGINAL.oddsEnabled
    ;(config as any).sentry.dsn = ORIGINAL.sentryDsn
    ;(config as any).catalog.tmdbEnabled = ORIGINAL.tmdbEnabled
    ;(config as any).catalog.igdbEnabled = ORIGINAL.igdbEnabled
    ;(config as any).instagram.enabled = ORIGINAL.instagramEnabled
    ;(config as any).writing.enabled = ORIGINAL.writingEnabled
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
            tmdb: true,
            igdb: true,
            instagram: true,
            writing: true,
            sentry: true,
        })
    })

    it('reports the catalog credentials each lookup needs (#285)', () => {
        enableAll()
        ;(config as any).catalog.tmdbEnabled = false
        ;(config as any).catalog.igdbEnabled = false
        const byName = Object.fromEntries(
            resolveCapabilities().map((c) => [c.name, c]),
        )
        expect(byName.tmdb).toMatchObject({
            enabled: false,
            requires: 'TMDB_READ_ACCESS_TOKEN',
        })
        expect(byName.igdb).toMatchObject({
            enabled: false,
            requires: 'TWITCH_CLIENT_ID + TWITCH_CLIENT_SECRET',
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
