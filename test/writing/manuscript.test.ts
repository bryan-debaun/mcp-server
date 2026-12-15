import { describe, expect, it } from 'vitest'
import {
    applyEdit,
    checkPath,
    searchFile,
} from '../../src/domain/writing/manuscript'

describe('applyEdit', () => {
    it('replaces the one place the text occurs', () => {
        expect(
            applyEdit('The sea was calm.', { find: 'calm', replace: 'flat' }),
        ).toBe('The sea was flat.')
    })

    it('takes the replacement literally', () => {
        expect(applyEdit('a b c', { find: 'b', replace: "$& $' $1" })).toBe(
            "a $& $' $1 c",
        )
    })

    it('removes text when the replacement is empty', () => {
        expect(applyEdit('a very b', { find: ' very', replace: '' })).toBe(
            'a b',
        )
    })

    it.each([
        ['is not there', 'one two', 'three', /not in the file/],
        ['is there twice', 'one one', 'one', /more than once/],
        ['overlaps itself', 'aaa', 'aa', /more than once/],
        ['has the other quotes', 'It’s late', "It's", /quotation marks/],
        ['is empty', 'one', '', /empty/],
    ])('refuses text that %s', (_, text, find, message) => {
        expect(() => applyEdit(text, { find, replace: 'x' })).toThrow(message)
    })

    it('refuses an edit that changes nothing', () => {
        expect(() => applyEdit('one', { find: 'one', replace: 'one' })).toThrow(
            /changes nothing/,
        )
    })
})

describe('checkPath', () => {
    it('accepts a Markdown file in a folder with spaces', () => {
        expect(checkPath('A Book/Part One.md')).toBe('A Book/Part One.md')
    })

    it.each([
        '../other/x.md',
        'a/../../x.md',
        '/x.md',
        'a//x.md',
        './x.md',
        'notes.txt',
        '.github/workflows/x.yml',
    ])('refuses %s', (path) => {
        expect(() => checkPath(path)).toThrow(/Invalid path/)
    })
})

describe('searchFile', () => {
    const find = (text: string, query: string) =>
        searchFile('a.md', text, query)

    it('finds every occurrence, whatever its case, by line', () => {
        expect(
            find('Rain.\n\nThe rain, rain.', 'RAIN').map((m) => m.line),
        ).toEqual([1, 3, 3])
    })

    it('finds curly quotes by straight ones, and shows them as written', () => {
        expect(find('“Don’t,” she said.', '"don\'t,"')).toEqual([
            { path: 'a.md', line: 1, excerpt: '“Don’t,” she said.' },
        ])
    })

    it('reads the query as text, not as a pattern', () => {
        expect(find('What? (No.)', '(no.)')).toHaveLength(1)
        expect(find('and/or - so', 'and/or - so')).toHaveLength(1)
        expect(find('What', 'W.at')).toEqual([])
    })

    it('cuts a long paragraph down to what surrounds the match', () => {
        const [match] = find(`${'a'.repeat(500)}X${'b'.repeat(500)}`, 'x')
        expect(match.excerpt).toBe(`${'a'.repeat(120)}X${'b'.repeat(120)}`)
    })
})
