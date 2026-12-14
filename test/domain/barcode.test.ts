import { describe, expect, it } from 'vitest'
import {
    barcodeForms,
    barcodeOf,
    normalizeBarcode,
} from '../../src/domain/barcode'
import { ValidationError } from '../../src/domain/errors'

describe('barcodes (#284)', () => {
    it('accepts a UPC-A or EAN-13 with its check digit right', () => {
        expect(normalizeBarcode('634904032463')).toBe('634904032463')
        expect(normalizeBarcode('4006381333931')).toBe('4006381333931')
        // The UPC with a leading zero is its EAN-13.
        expect(normalizeBarcode('0634904032425')).toBe('0634904032425')
    })

    it('drops the spaces and hyphens people type', () => {
        expect(normalizeBarcode(' 6 34904-03246 3 ')).toBe('634904032463')
    })

    it('refuses a wrong check digit, a wrong length or letters', () => {
        expect(normalizeBarcode('634904032464')).toBeNull()
        expect(normalizeBarcode('63490403246')).toBeNull()
        expect(normalizeBarcode('63490403246333')).toBeNull()
        expect(normalizeBarcode('63490403246X')).toBeNull()
        expect(normalizeBarcode('')).toBeNull()
    })

    it('names the bad value in a ValidationError', () => {
        expect(() => barcodeOf('12345')).toThrow(ValidationError)
        expect(() => barcodeOf('12345')).toThrow('Invalid upc: 12345')
        expect(barcodeOf('634904032463')).toBe('634904032463')
    })

    it('knows a UPC by both of its forms', () => {
        expect(barcodeForms('634904032425')).toEqual([
            '634904032425',
            '0634904032425',
        ])
        expect(barcodeForms('0634904032425')).toEqual([
            '0634904032425',
            '634904032425',
        ])
        expect(barcodeForms('4006381333931')).toEqual(['4006381333931'])
    })
})
