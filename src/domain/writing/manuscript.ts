// The rules of the manuscript: Markdown files on `main`, which only their
// author writes, and edits proposed on one other branch for them to review.

import { ValidationError } from '../../domain/errors'

/** The author's text. Every read is of this branch; nothing here writes it. */
export const MAIN_BRANCH = 'main'

/** The one branch proposals are written to. */
export const SUGGESTIONS_BRANCH = 'claude/suggestions'

/** How much of the line is kept either side of a search match. */
const EXCERPT_MARGIN = 120

export interface ManuscriptFile {
    path: string
    /** In bytes. */
    size: number
}

export interface Edit {
    /** The text to change, exactly as it stands. Must occur once. */
    find: string
    replace: string
}

export interface SearchMatch {
    path: string
    /** From 1. */
    line: number
    /** The match and what surrounds it on its line, verbatim. */
    excerpt: string
}

export const isMarkdown = (path: string) => /\.md$/i.test(path)

/** A file of the manuscript: relative, inside the repository, Markdown. */
export function checkPath(path: string): string {
    const parts = path.split('/')
    if (parts.some((p) => p === '' || p === '.' || p === '..')) {
        throw new ValidationError(
            'Invalid path: give it as the file list does, relative to the repository',
        )
    }
    if (!isMarkdown(path)) {
        throw new ValidationError('Invalid path: only Markdown files (.md)')
    }
    return path
}

/**
 * Curly quotes as straight ones. The manuscript mixes both, and they look
 * alike to whoever is typing the query. One character for one, so a position
 * in the result is the same position in the original.
 */
const foldQuotes = (text: string) =>
    text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')

/**
 * The text with the one edit made. Text found nowhere, or in more than one
 * place, is refused rather than guessed at.
 */
export function applyEdit(text: string, { find, replace }: Edit): string {
    if (find === '') {
        throw new ValidationError('Invalid edit: the text to find is empty')
    }
    if (find === replace) {
        throw new ValidationError('Invalid edit: it changes nothing')
    }
    const at = text.indexOf(find)
    if (at === -1) {
        throw new ValidationError(
            foldQuotes(text).includes(foldQuotes(find))
                ? 'Invalid edit: the text to find differs from the file in its quotation marks (curly or straight); copy it exactly'
                : 'Invalid edit: the text to find is not in the file. It must match exactly, and an earlier proposal may already have changed it',
        )
    }
    if (text.indexOf(find, at + 1) !== -1) {
        throw new ValidationError(
            'Invalid edit: the text to find is in the file more than once; include more of what surrounds it',
        )
    }
    // Not String.replace, which reads `$&` and the like in the replacement.
    return text.slice(0, at) + replace + text.slice(at + find.length)
}

/** Every place the query occurs, ignoring case and the style of quotes. */
export function searchFile(
    path: string,
    text: string,
    query: string,
): SearchMatch[] {
    const pattern = new RegExp(
        foldQuotes(query).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'),
        'giu',
    )
    return text.split('\n').flatMap((line, i) =>
        [...foldQuotes(line).matchAll(pattern)].map((match) => ({
            path,
            line: i + 1,
            excerpt: line.slice(
                Math.max(0, match.index - EXCERPT_MARGIN),
                match.index + match[0].length + EXCERPT_MARGIN,
            ),
        })),
    )
}
