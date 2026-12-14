// Movies from TMDB (#285), with its API Read Access Token as a bearer. TMDB
// asks that whatever shows its data credit it; `source` carries the name
// and a link for that.
//   https://developer.themoviedb.org/reference/search-movie
//   https://developer.themoviedb.org/reference/movie-details

import { SourceUnavailableError, ValidationError } from '../domain/errors'
import {
    type CatalogSource,
    isoDate,
    type MovieDraft,
    SUGGESTION_LIMIT,
    type Suggestion,
    yearOf,
} from './domain'
import type { Upstream } from './upstream'

const BASE = 'https://api.themoviedb.org/3'
const IMAGES = 'https://image.tmdb.org/t/p'
const PAGE = 'https://www.themoviedb.org/movie'

export interface TmdbSearch {
    results: {
        id: number
        title: string
        release_date?: string
        poster_path?: string | null
    }[]
}

export interface TmdbMovie {
    id: number
    title: string
    overview?: string
    release_date?: string
    imdb_id?: string | null
    poster_path?: string | null
    credits?: { crew?: { job: string; name: string }[] }
}

export function toMovieSuggestions(body: TmdbSearch): Suggestion[] {
    return body.results.slice(0, SUGGESTION_LIMIT).map((m) => ({
        lookupId: String(m.id),
        title: m.title,
        year: yearOf(isoDate(m.release_date)),
        // The director needs a call per result; the lookup has it.
        credit: null,
        imageUrl: m.poster_path ? `${IMAGES}/w92${m.poster_path}` : null,
        source: { name: 'TMDB', id: String(m.id), url: `${PAGE}/${m.id}` },
    }))
}

export function toMovieDraft(movie: TmdbMovie): MovieDraft {
    return {
        title: movie.title,
        description: movie.overview?.trim() || null,
        releasedAt: isoDate(movie.release_date),
        tmdbId: String(movie.id),
        imdbId: movie.imdb_id || null,
        directors: (movie.credits?.crew ?? [])
            .filter((c) => c.job === 'Director')
            .map((c) => c.name),
        posterUrl: movie.poster_path
            ? `${IMAGES}/w500${movie.poster_path}`
            : null,
        source: {
            name: 'TMDB',
            id: String(movie.id),
            url: `${PAGE}/${movie.id}`,
        },
    }
}

export function createTmdbSource(
    upstream: Upstream,
    token: string | undefined,
): CatalogSource<MovieDraft> {
    function headers() {
        if (!token) {
            throw new SourceUnavailableError(
                'TMDB is not configured (TMDB_READ_ACCESS_TOKEN)',
            )
        }
        return { headers: { Authorization: `Bearer ${token}` } }
    }
    return {
        async suggest(query) {
            const params = new URLSearchParams({
                query,
                include_adult: 'false',
            })
            return toMovieSuggestions(
                await upstream.json<TmdbSearch>(
                    `${BASE}/search/movie?${params}`,
                    headers(),
                ),
            )
        },
        async lookup(id) {
            if (!/^\d+$/.test(id)) {
                throw new ValidationError(`Invalid TMDB id: ${id}`)
            }
            return toMovieDraft(
                await upstream.json<TmdbMovie>(
                    `${BASE}/movie/${id}?append_to_response=credits`,
                    headers(),
                    { entity: 'Movie', id },
                ),
            )
        },
    }
}
