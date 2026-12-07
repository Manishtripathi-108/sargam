import { IMAGE_FALLBACKS } from '../constants/common.constants';
import type { ImageAsset } from '../types/core/image.model';

/**
 * Safely converts a given value to a number.
 * Returns 0 if the value is null, undefined, or cannot be converted.
 * @param value - The value to convert to a number.
 * @returns The converted number, or 0 if the conversion fails.
 */
export const safeParseNumber = (value?: string | number | null): number => Number(value ?? 0);

/**
 * Decodes common HTML and XML character entities in a single pass.
 * Decodes `&amp;` last so double-encoded inputs such as `&amp;#x27;` stay intact.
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
 * Decodes HTML/XML entities from an optional string, returning `null` when absent.
 *
 * @param value - The string to decode from HTML/XML entities.
 * @returns The decoded string, or `null` if the input is `null` or `undefined`.
 */
export const decodeHtmlEntities = (value?: string | null): string | null => (value ? decodeTextEntities(value) : null);

/**
 * Returns an ImageAsset with all quality levels set to the fallback audio cover image.
 * Used when no image is provided for an audio entity.
 * @returns An ImageAsset with low, medium, high, ultra, and original fields set to the fallback image.
 */
export const createFallbackImageAsset = (): ImageAsset => ({
    low: IMAGE_FALLBACKS.AUDIO_COVER,
    medium: IMAGE_FALLBACKS.AUDIO_COVER,
    high: IMAGE_FALLBACKS.AUDIO_COVER,
    ultra: IMAGE_FALLBACKS.AUDIO_COVER,
    original: IMAGE_FALLBACKS.AUDIO_COVER,
});
