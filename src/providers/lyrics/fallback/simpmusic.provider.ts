import { env } from '../../../config/env';
import type { NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { SimpMusicApiResponse, SimpMusicEntry } from '../../../types/lyrics';
import { createHttpClient } from '../../../utils/http.utils';
import {
    buildNormalizedLyrics,
    markInstrumentalGaps,
    parseEnhancedLrc,
    parseLrc,
    parsePlainLyrics,
    splitBackgroundVocals,
} from '../../../utils/lyrics';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 10_000;

const client = createHttpClient({
    browserHeaders: false,
    headers: { Accept: 'application/json' },
});

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string | null {
    return env.SIMPMUSIC_LYRICS_BASE_URL ? env.SIMPMUSIC_LYRICS_BASE_URL.replace(/\/$/, '') : null;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback SimpMusic database adapter (`SIMPMUSIC_LYRICS_BASE_URL`)
 * keyed strictly by optional YouTube `videoId`. Skipped automatically when unset.
 */
export const simpMusicProvider: LyricsProvider = {
    id: 'simpmusic',
    name: 'SimpMusic',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],
    requiresVideoId: true,

    isConfigured: () => Boolean(getBaseUrl()),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const baseUrl = getBaseUrl();
        if (!baseUrl || !query.videoId) return null;

        try {
            const res = await client.get<SimpMusicApiResponse>(`${baseUrl}/${encodeURIComponent(query.videoId)}`, {
                signal,
            });
            const entries = res.data?.success && Array.isArray(res.data.data) ? res.data.data : [];
            if (entries.length === 0) return null;

            let best: SimpMusicEntry | null = null;
            let bestDelta = Infinity;

            for (const entry of entries) {
                const entryDurMs =
                    typeof entry.duration === 'number' && entry.duration > 0 ? entry.duration * 1_000 : 0;
                const delta =
                    query.durationMs && query.durationMs > 0 && entryDurMs > 0
                        ? Math.abs(entryDurMs - query.durationMs)
                        : 0;
                if (query.durationMs && query.durationMs > 0 && entryDurMs > 0 && delta > MAX_DURATION_DELTA_MS) {
                    continue;
                }
                if (delta < bestDelta) {
                    bestDelta = delta;
                    best = entry;
                }
            }

            best ??= entries[0];
            const entryDurMs =
                typeof best.duration === 'number' && best.duration > 0 ? Math.round(best.duration * 1_000) : undefined;
            const meta = {
                provider_id: query.videoId,
                title: best.songTitle ?? query.title,
                artist: query.artist,
                album: query.album,
                duration_ms: entryDurMs ?? query.durationMs,
            };

            if (best.richSyncLyrics?.trim()) {
                const rich = parseEnhancedLrc(best.richSyncLyrics);
                if (rich && rich.lines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'simpmusic',
                        syncLevel: 'word',
                        lines: markInstrumentalGaps(splitBackgroundVocals(rich.lines)),
                        plainText: best.plainLyrics ?? best.plainLyric,
                        lrcText: best.syncedLyrics,
                        elrcText: best.richSyncLyrics,
                        metadata: meta,
                    });
                }
            }

            if (best.syncedLyrics?.trim()) {
                const parsed = parseLrc(best.syncedLyrics);
                if (parsed.lines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'simpmusic',
                        syncLevel: parsed.hasWordSync ? 'word' : 'line',
                        lines: splitBackgroundVocals(parsed.lines),
                        plainText: best.plainLyrics ?? best.plainLyric,
                        lrcText: best.syncedLyrics,
                        metadata: meta,
                    });
                }
            }

            const plain = (best.plainLyrics ?? best.plainLyric)?.trim();
            if (plain) {
                const plainLines = parsePlainLyrics(plain);
                if (plainLines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'simpmusic',
                        syncLevel: 'unsynced',
                        lines: plainLines,
                        plainText: plain,
                        metadata: meta,
                    });
                }
            }

            return null;
        } catch {
            return null;
        }
    },
};
