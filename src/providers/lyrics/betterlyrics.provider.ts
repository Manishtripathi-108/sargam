import { env } from '../../config/env';
import type { Lyrics } from '../../types/core/lyrics.model';
import { createLyricsHttpClient, normalizeTtmlResponse } from './lyrics.http';
import type { LyricsProvider, LyricsQuery } from './lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_BETTER_LYRICS_URL = 'https://lyrics-api.boidu.dev/getLyrics';

type BetterLyricsApiResponse = {
    ttml?: unknown;
};

const client = createLyricsHttpClient();

/* -------------------------------- Provider -------------------------------- */

/**
 * BetterLyrics adapter fetching Apple Music syllable-timed TTML keyed on title,
 * artist, duration (seconds), and optional album.
 */
export const betterLyricsProvider: LyricsProvider = {
    info: {
        id: 'betterlyrics',
        name: 'BetterLyrics',
        description: 'Keyless Apple Music TTML lyrics with syllable timing, sections, translations, and songwriters.',
        configured: true,
        supports_word_sync: true,
        supports_line_sync: true,
        supports_plain: true,
        supports_search: false,
        supports_get_by_id: false,
        requires_video_id: false,
    },

    async getLyrics(query: LyricsQuery): Promise<Lyrics | null> {
        const endpoint = env.BETTER_LYRICS_BASE_URL ?? DEFAULT_BETTER_LYRICS_URL;
        const durationSec = query.durationMs && query.durationMs > 0 ? Math.round(query.durationMs / 1_000) : undefined;

        const params: Record<string, string> = {
            s: query.track,
            a: query.artist ?? '',
        };
        if (durationSec && durationSec > 0) params.d = String(durationSec);
        if (query.album) params.al = query.album;

        try {
            const res = await client.get<BetterLyricsApiResponse>(endpoint, { params });
            const ttml = typeof res.data?.ttml === 'string' ? res.data.ttml : '';
            if (!ttml.trim()) return null;

            return normalizeTtmlResponse({
                source: 'betterlyrics',
                ttml,
                upstreamSource: 'Apple Music',
                metadata: {
                    track_name: query.track,
                    artist_name: query.artist ?? null,
                    album_name: query.album ?? null,
                    duration_ms: query.durationMs ?? null,
                },
            });
        } catch {
            return null;
        }
    },
};
