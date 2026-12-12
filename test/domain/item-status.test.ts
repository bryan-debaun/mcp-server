import { describe, expect, it } from 'vitest'
import { itemStatusLabel, parseItemStatus } from '../../src/domain/item-status'

describe('ItemStatus value object', () => {
    it.each([
        ['NOT_STARTED', 'NOT_STARTED'],
        ['not started', 'NOT_STARTED'],
        ['Not-Started', 'NOT_STARTED'],
        ['in progress', 'IN_PROGRESS'],
        ['InProgress', 'IN_PROGRESS'],
        ['completed', 'COMPLETED'],
        ['finished', 'COMPLETED'],
    ])('reads %s as %s', (input, expected) => {
        expect(parseItemStatus(input)).toBe(expected)
    })

    it('returns undefined for absent or unknown input', () => {
        for (const input of [undefined, null, '', 'abandoned']) {
            expect(parseItemStatus(input)).toBeUndefined()
        }
    })

    it('labels each status for people', () => {
        expect(itemStatusLabel('NOT_STARTED')).toBe('Not started')
        expect(itemStatusLabel('IN_PROGRESS')).toBe('In progress')
        expect(itemStatusLabel('COMPLETED')).toBe('Completed')
        expect(itemStatusLabel(undefined)).toBeUndefined()
    })
})
