// A release's barcode (#284): a UPC-A (12 digits) or an EAN-13 (13 digits),
// with its check digit right. Kept as printed: MusicBrainz and Spotify each
// record the 12-digit UPC of a North American release, not its EAN-13 form.

import { ValidationError } from './errors'

/** The GS1 check digit for the digits before it. */
function checkDigit(body: string): number {
    let sum = 0
    // Weights 3, 1, 3, ... from the digit next to the check digit.
    for (let i = 0; i < body.length; i++) {
        const fromRight = body.length - 1 - i
        sum += Number(body[i]) * (fromRight % 2 === 0 ? 3 : 1)
    }
    return (10 - (sum % 10)) % 10
}

/**
 * The barcode's digits, spaces and hyphens removed; null when it isn't a
 * UPC-A or EAN-13 (wrong length or check digit).
 */
export function normalizeBarcode(value: string): string | null {
    const digits = value.replace(/[\s-]/g, '')
    if (!/^\d{12,13}$/.test(digits)) return null
    return checkDigit(digits.slice(0, -1)) === Number(digits.at(-1))
        ? digits
        : null
}

/** `normalizeBarcode`, or a `ValidationError` naming the value. */
export function barcodeOf(value: string): string {
    const barcode = normalizeBarcode(value)
    if (!barcode) {
        throw new ValidationError(
            `Invalid upc: ${value} is not a UPC-A (12 digits) or EAN-13 (13 digits)`,
        )
    }
    return barcode
}

/**
 * The forms one barcode may be recorded under: a 12-digit UPC is also the
 * EAN-13 with a leading zero, and the other way round.
 */
export function barcodeForms(barcode: string): string[] {
    if (barcode.length === 12) return [barcode, `0${barcode}`]
    if (barcode.startsWith('0')) return [barcode, barcode.slice(1)]
    return [barcode]
}
