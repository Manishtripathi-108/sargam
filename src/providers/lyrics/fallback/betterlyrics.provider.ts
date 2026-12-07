import { env } from '../../../config/env';
import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { BetterLyricsApiResponse } from '../../../types/lyrics';
import { createHttpClient } from '../../../utils/http.utils';
import { normalizeTtmlResponse } from '../../../utils/lyrics';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';

/* ------------------------------- Client ----------------------------------- */

const client = createHttpClient({
    browserHeaders: false,
    headers: { Accept: 'application/json' },
});

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback BetterLyrics proxy (`BETTER_LYRICS_BASE_URL`) serving Apple TTML.
 * Skipped automatically whenever `BETTER_LYRICS_BASE_URL` is not configured.
 */
export const betterLyricsProvider: LyricsProvider = {
    id: 'betterlyrics',
    name: 'BetterLyrics',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'ttml', 'structured'],

    isConfigured: () => Boolean(env.BETTER_LYRICS_BASE_URL),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const endpoint = env.BETTER_LYRICS_BASE_URL;
        if (!endpoint) return null;

        const durationSec = query.durationMs && query.durationMs > 0 ? Math.round(query.durationMs / 1_000) : undefined;
        const params: Record<string, string> = {
            s: query.title,
            a: query.artist,
        };
        if (durationSec && durationSec > 0) params.d = String(durationSec);
        if (query.album) params.al = query.album;

        try {
            const res = await client.get<BetterLyricsApiResponse>(endpoint, { params, signal });
            const ttml = typeof res.data?.ttml === 'string' ? res.data.ttml : '';
            if (!ttml.trim()) return null;

            return normalizeTtmlResponse({
                provider: 'betterlyrics',
                ttml,
                upstreamSource: 'Apple Music',
                metadata: {
                    title: query.title,
                    artist: query.artist,
                    album: query.album,
                    duration_ms: query.durationMs,
                },
            });
        } catch {
            return null;
        }
    },
};
