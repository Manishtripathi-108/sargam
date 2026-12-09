import { IMAGE_FALLBACKS } from '../constants/common.constants';
import type { ImageAsset } from '../types/core/image.model';

/**
 * Converts a provider value using JavaScript's `Number` coercion.
 * @param value - Numeric value or string from a provider payload.
 * @returns Zero for `null` or `undefined`. Unparseable strings produce `NaN`.
 *
 * @example
 * safeParseNumber('42'); // 42
 * safeParseNumber('unavailable'); // NaN
 */
export const safeParseNumber = (value?: string | number | null): number => Number(value ?? 0);

/**
 * Decodes common named and numeric HTML and XML character entities.
 * The named ampersand is decoded last, so `&amp;#x27;` becomes `&#x27;`.
 *
 * @param value - Input text possibly containing HTML/XML entities.
 * @returns The decoded text.
 * @example
 * decodeTextEntities("don&#x27;t &amp; won&#39;t") // "don't & won't"
 */
export const decodeTextEntities = (value: string): string => {
    if (!value.includes('&')) return value;

    return value
        .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => {
            const cp = Number.parseInt(hex, 16);
            return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        })
        .replace(/&#(\d+);/g, (_match, dec: string) => {
            const cp = Number.parseInt(dec, 10);
            return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        })
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
};

/**
 * Decodes HTML and XML entities in optional provider metadata.
 *
 * @param value - The string to decode from HTML/XML entities.
 * @returns The decoded string, or `null` for `undefined`, `null`, or an empty string.
 *
 * @example
 * decodeHtmlEntities('Rock &amp; Roll'); // 'Rock & Roll'
 * decodeHtmlEntities(''); // null
 */
export const decodeHtmlEntities = (value?: string | null): string | null => (value ? decodeTextEntities(value) : null);

/**
 * Supplies a cover asset when an audio entity has no provider artwork.
 * @returns An image asset with the same fallback URL at every quality level.
 *
 * @example
 * const artwork = createFallbackImageAsset();
 * artwork.low === artwork.original; // true
 */
export const createFallbackImageAsset = (): ImageAsset => ({
    low: IMAGE_FALLBACKS.AUDIO_COVER,
    medium: IMAGE_FALLBACKS.AUDIO_COVER,
    high: IMAGE_FALLBACKS.AUDIO_COVER,
    ultra: IMAGE_FALLBACKS.AUDIO_COVER,
    original: IMAGE_FALLBACKS.AUDIO_COVER,
});
