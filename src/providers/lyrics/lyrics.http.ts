import { env } from '../../config/env';
import type { Lyrics, LyricsMetadata, LyricsProviderId } from '../../types/core/lyrics.model';
import { createHttpClient } from '../../utils/http.utils';
import { buildUnifiedLyrics, parseTtml, splitBackgroundVocals } from '../../utils/lyrics.utils';
import type { AxiosInstance } from 'axios';

/* ------------------------------- HTTP Client ------------------------------ */

/**
 * Shared non-throwing HTTP helper options for lyrics providers.
 */
export function createLyricsHttpClient(
    options: {
        baseURL?: string;
        headers?: Record<string, string>;
        browserHeaders?: boolean;
    } = {}
): AxiosInstance {
    return createHttpClient({
        baseURL: options.baseURL,
        timeout: env.LYRICS_TIMEOUT_MS,
        browserHeaders: options.browserHeaders ?? false,
        headers: {
            Accept: 'application/json, text/plain, application/xml, */*',
            'User-Agent': `${env.APP_NAME}/1.0.0 (${env.APP_URL})`,
            ...options.headers,
        },
    });
}

/* ----------------------------- TTML Helper -------------------------------- */

/**
 * Converts a raw Apple TTML XML string into a normalized {@link Lyrics} payload,
 * applying bracketed background splitting while keeping native `x-bg` spans intact.
 */
export function normalizeTtmlResponse(params: {
    source: LyricsProviderId;
    ttml: string;
    upstreamSource?: string | null;
    metadata?: Partial<LyricsMetadata>;
}): Lyrics | null {
    const parsed = parseTtml(params.ttml);
    if (!parsed || parsed.lines.length === 0) return null;

    const lines = splitBackgroundVocals(parsed.lines);

    return buildUnifiedLyrics({
        source: params.source,
        syncType: parsed.syncType,
        lines,
        ttml: params.ttml.trim(),
        metadata: {
            provider_id: params.metadata?.provider_id ?? null,
            upstream_source: params.upstreamSource ?? 'Apple Music',
            track_name: params.metadata?.track_name ?? null,
            artist_name: params.metadata?.artist_name ?? null,
            album_name: params.metadata?.album_name ?? null,
            duration_ms: parsed.durationMs ?? params.metadata?.duration_ms ?? null,
            language: parsed.language ?? params.metadata?.language ?? null,
            songwriters: parsed.songwriters.length > 0 ? parsed.songwriters : (params.metadata?.songwriters ?? []),
            agents: parsed.agents.length > 0 ? parsed.agents : (params.metadata?.agents ?? []),
            sections: parsed.sections.length > 0 ? parsed.sections : (params.metadata?.sections ?? []),
            translations: parsed.translations.length > 0 ? parsed.translations : (params.metadata?.translations ?? []),
            has_transliteration: parsed.hasTransliteration || (params.metadata?.has_transliteration ?? false),
            copyright: params.metadata?.copyright ?? null,
        },
    });
}
