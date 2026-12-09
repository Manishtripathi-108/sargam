import type { SongAudio, StreamItem, StreamQuality } from '../types/core/song.model';

const STREAM_QUALITY_ORDER: readonly StreamQuality[] = ['very_low', 'low', 'medium', 'high', 'lossless', 'hi_res'];

const STREAM_QUALITY_FALLBACKS: Record<StreamQuality, readonly StreamQuality[]> = {
    very_low: ['very_low', 'low', 'medium', 'high'],
    low: ['low', 'very_low', 'medium', 'high'],
    medium: ['medium', 'high', 'low', 'very_low'],
    high: ['high', 'medium', 'low', 'very_low'],
    lossless: ['lossless', 'hi_res', 'high', 'medium', 'low', 'very_low'],
    hi_res: ['hi_res', 'lossless', 'high', 'medium', 'low', 'very_low'],
};

/**
 * Checks the configured fallback order for a quality tier before using the first available stream.
 *
 * @param streams - Available streams for a track.
 * @param quality - Desired stream quality tier.
 * @returns The best matching stream, or `null` if `streams` is empty.
 *
 * @example
 * ```ts
 * const best = selectPreferredStream(streams, 'lossless');
 * ```
 */
export function selectPreferredStream(streams: readonly StreamItem[], quality: StreamQuality): StreamItem | null {
    const order = STREAM_QUALITY_FALLBACKS[quality];
    for (const candidate of order) {
        const match = streams.find((s) => s.quality === candidate);
        if (match) {
            return match;
        }
    }
    return streams[0] ?? null;
}

/**
 * Converts a decoded `SongAudio` URL map into an ordered list of normalized `StreamItem` objects.
 *
 * @param params - Audio URL map, provider bitrate metadata, MIME type, and source identifier.
 * @returns An array of `StreamItem` objects ordered from lowest to highest quality.
 *
 * @example
 * ```ts
 * buildStreamItemsFromAudio({
 *     audio: { low: 'https://.../96.mp4', high: 'https://.../320.mp4' },
 *     bitrates: { low: 96, high: 320 },
 *     mimeType: 'audio/mp4',
 *     source: 'saavn',
 * });
 * ```
 */
export function buildStreamItemsFromAudio({
    audio,
    bitrates,
    mimeType,
    source,
}: {
    audio: SongAudio;
    bitrates: Partial<Record<StreamQuality, number>>;
    mimeType: string;
    source: string;
}): StreamItem[] {
    const streams: StreamItem[] = [];

    for (const quality of STREAM_QUALITY_ORDER) {
        const url = audio[quality];
        if (!url) continue;

        streams.push({
            url,
            quality,
            mime_type: mimeType,
            bitrate_kbps: bitrates[quality] ?? null,
            bit_depth: null,
            sample_rate: null,
            is_preview: false,
            source,
        });
    }

    return streams;
}

/**
 * Normalizes a sample rate value that may be expressed in kHz (e.g., `44.1`, `96`) into Hz (`44100`, `96000`).
 *
 * @param rate - Positive, finite rate in Hz or kHz. Values below `1000` are treated as kHz.
 * @returns Rounded sample rate in Hz, or `null` for a missing, zero, or negative rate.
 *
 * @example
 * ```ts
 * normalizeSampleRateHz(44.1); // 44100
 * normalizeSampleRateHz(96);   // 96000
 * ```
 */
export function normalizeSampleRateHz(rate?: number | null): number | null {
    if (!rate || rate <= 0) return null;
    return rate < 1000 ? Math.round(rate * 1000) : Math.round(rate);
}
