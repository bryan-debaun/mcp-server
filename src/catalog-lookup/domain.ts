// Catalog suggestions and lookups (#285): what the outside catalogs offer
// when someone adds a book, movie, game or album, in this server's terms.
// Nothing here is saved. A draft is the start of a create input that the
// caller edits before saving.

import { ValidationError } from '../domain/errors'
import type { AlbumTrack, AlbumType } from '../kinds/albums/domain'

/** The kinds that can be looked up, by their kind name. */
export const LOOKUP_KINDS = ['book', 'movie', 'videogame', 'album'] as const
export type LookupKind = (typeof LOOKUP_KINDS)[number]

/** Where a suggestion or draft came from, for attribution and a link back. */
export interface SourceRef {
    name: 'Open Library' | 'TMDB' | 'IGDB' | 'MusicBrainz'
    /** The source's own id for the work. */
    id: string
    /** The work's page at the source. */
    url: string
}

/** One candidate while someone types a title. */
export interface Suggestion {
    /**
     * What to pass to the kind's lookup: an ISBN, a TMDB id, an IGDB id or a
     * MusicBrainz release-group id.
     */
    lookupId: string
    title: string
    /** Year of first release or publication, when known. */
    year: number | null
    /** Author, director, developer or artist, when the search result says. */
    credit: string | null
    /** A small image, when the source has one. */
    imageUrl: string | null
    source: SourceRef
}

export interface BookDraft {
    title: string
    description: string | null
    /** ISBN-13. */
    isbn: string
    /** ISO date. A year alone becomes January 1. */
    publishedAt: string | null
    /** By name: the caller matches them to authors in the library. */
    authors: string[]
    coverUrl: string | null
    source: SourceRef
}

export interface MovieDraft {
    title: string
    description: string | null
    releasedAt: string | null
    tmdbId: string
    imdbId: string | null
    directors: string[]
    posterUrl: string | null
    source: SourceRef
}

/** The platforms the library records; others the game is on are left out. */
export const DRAFT_PLATFORMS = ['PlayStation', 'Xbox', 'PC'] as const
export type DraftPlatform = (typeof DRAFT_PLATFORMS)[number]

export interface VideoGameDraft {
    title: string
    description: string | null
    releasedAt: string | null
    igdbId: string
    platforms: DraftPlatform[]
    developers: string[]
    coverUrl: string | null
    source: SourceRef
}

export interface AlbumDraft {
    title: string
    albumType: AlbumType
    releasedAt: string | null
    musicbrainzId: string
    /** The barcode looked up by, when it was one (#284). */
    upc: string | null
    /** The Spotify album looked up by, when it was one (#284). */
    spotifyId: string | null
    /** By name: the caller matches them to artists in the library. */
    artists: string[]
    coverUrl: string | null
    source: SourceRef
}

/** What MusicBrainz knows of an album beyond its draft (#284). */
export interface AlbumDetails {
    /** From one representative release of the group. */
    tracks: AlbumTrack[]
    /** That release's barcode, when it has a valid one. */
    barcode: string | null
    /** The group's front cover, when the Cover Art Archive has one. */
    coverUrl: string | null
}

export interface DraftsByKind {
    book: BookDraft
    movie: MovieDraft
    videogame: VideoGameDraft
    album: AlbumDraft
}

/** One outside catalog, for one kind. */
export interface CatalogSource<D> {
    suggest(query: string): Promise<Suggestion[]>
    /** The work with this id. Throws `NotFoundError` when there is none. */
    lookup(id: string): Promise<D>
}

/** The album source, which also fetches an album's track list. */
export interface AlbumCatalogSource extends CatalogSource<AlbumDraft> {
    /** The release group's details. `NotFoundError` when there is no such group. */
    details(musicbrainzId: string): Promise<AlbumDetails>
}

/** The most suggestions any source returns. */
export const SUGGESTION_LIMIT = 8

// --- ISBN --------------------------------------------------------------------

function isbn10CheckDigit(first9: string): string {
    let sum = 0
    for (let i = 0; i < 9; i++) sum += Number(first9[i]) * (10 - i)
    const check = (11 - (sum % 11)) % 11
    return check === 10 ? 'X' : String(check)
}

function isbn13CheckDigit(first12: string): string {
    let sum = 0
    for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1)
    return String((10 - (sum % 10)) % 10)
}

/**
 * An ISBN-10 or ISBN-13, hyphens and spaces allowed, as ISBN-13 digits; null
 * when it isn't one (wrong length, wrong check digit).
 */
export function normalizeIsbn(value: string): string | null {
    const raw = value.replace(/[\s-]/g, '').toUpperCase()
    if (/^\d{9}[\dX]$/.test(raw)) {
        if (isbn10CheckDigit(raw.slice(0, 9)) !== raw[9]) return null
        const twelve = `978${raw.slice(0, 9)}`
        return twelve + isbn13CheckDigit(twelve)
    }
    if (/^97[89]\d{10}$/.test(raw)) {
        return isbn13CheckDigit(raw.slice(0, 12)) === raw[12] ? raw : null
    }
    return null
}

/** `normalizeIsbn`, or a `ValidationError` naming the value. */
export function isbnOf(value: string): string {
    const isbn = normalizeIsbn(value)
    if (!isbn) throw new ValidationError(`Invalid ISBN: ${value}`)
    return isbn
}

// --- Dates -------------------------------------------------------------------

const MONTHS = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec',
]

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * A source's date as an ISO date (`2016-11-10`), or null. Takes ISO dates
 * and their prefixes (`2016-11`, `2016`), and Open Library's free text
 * (`October 1, 2019`, `Oct 2019`). A missing month or day becomes the first.
 */
export function isoDate(text: string | null | undefined): string | null {
    if (!text) return null
    const value = text.trim()
    const iso = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(value)
    if (iso) {
        return `${iso[1]}-${iso[2] ?? '01'}-${iso[3] ?? '01'}`
    }
    const year = /\b(\d{4})\b/.exec(value)?.[1]
    if (!year) return null
    const month = MONTHS.findIndex((m) => value.toLowerCase().includes(m))
    if (month === -1) return `${year}-01-01`
    const day = /\b(\d{1,2})\b(?!\d)/.exec(value.replace(year, ''))?.[1]
    return `${year}-${pad(month + 1)}-${pad(day ? Number(day) : 1)}`
}

/** The year of an ISO date, or null. */
export function yearOf(date: string | null): number | null {
    return date ? Number(date.slice(0, 4)) : null
}
