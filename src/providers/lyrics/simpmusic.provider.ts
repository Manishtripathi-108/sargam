import { env } from '../../config/env';
import type { Lyrics } from '../../types/core/lyrics.model';
import { AppError } from '../../utils/error.utils';
import {
    buildUnifiedLyrics,
    markInstrumentalGaps,
    parseEnhancedLrc,
    parseLrc,
    parsePlainLyrics,
    splitBackgroundVocals,
} from '../../utils/lyrics.utils';
import { createLyricsHttpClient } from './lyrics.http';
import type { LyricsProvider, LyricsQuery } from './lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_SIMPMUSIC_BASE_URL = 'https://api-lyrics.simpmusic.org/v1';
const MAX_DURATION_DELTA_MS = 10_000;

const client = createLyricsHttpClient();

/* --------------------------------- Types ---------------------------------- */

type SimpMusicEntry = {
    videoId?: string;
    songTitle?: string;
    duration?: number;
    richSyncLyrics?: string | null;
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
    plainLyric?: string | null;
};

type SimpMusicApiResponse = {
    success?: boolean;
    data?: SimpMusicEntry[];
};

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string {
    return (env.SIMPMUSIC_LYRICS_BASE_URL ?? DEFAULT_SIMPMUSIC_BASE_URL).replace(/\/$/, '');
}

async function fetchSimpMusicByVideoId(
    videoId: string,
    durationMs?: number,
    query?: LyricsQuery
): Promise<Lyrics | null> {
    try {
        const res = await client.get<SimpMusicApiResponse>(`${getBaseUrl()}/${encodeURIComponent(videoId)}`);
        if (!res.data?.success || !Array.isArray(res.data.data) || res.data.data.length === 0) {
            return null;
        }

        let best: SimpMusicEntry | null = null;
        let bestDelta = Infinity;

        for (const entry of res.data.data) {
            const entryDurMs = typeof entry.duration === 'number' && entry.duration > 0 ? entry.duration * 1_000 : 0;
            const delta = durationMs && durationMs > 0 && entryDurMs > 0 ? Math.abs(entryDurMs - durationMs) : 0;
            if (durationMs && durationMs > 0 && entryDurMs > 0 && delta > MAX_DURATION_DELTA_MS) {
                continue;
            }
            if (delta < bestDelta) {
                best = entry;
                bestDelta = delta;
            }
        }

        best ??= res.data.data[0];
        const entryDurMs =
            typeof best.duration === 'number' && best.duration > 0 ? Math.round(best.duration * 1_000) : null;
        const meta = {
            provider_id: videoId,
            upstream_source: 'SimpMusic',
            track_name: best.songTitle ?? query?.track ?? null,
            artist_name: query?.artist ?? null,
            album_name: query?.album ?? null,
            duration_ms: entryDurMs ?? durationMs ?? null,
        };

        if (best.richSyncLyrics?.trim()) {
            const rich = parseEnhancedLrc(best.richSyncLyrics);
            if (rich && rich.lines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'simpmusic',
                    syncType: 'word',
                    lines: markInstrumentalGaps(splitBackgroundVocals(rich.lines)),
                    plainOverride: best.plainLyrics ?? best.plainLyric ?? null,
                    lrcOverride: best.syncedLyrics ?? null,
                    elrcOverride: best.richSyncLyrics,
                    metadata: meta,
                });
            }
        }

        if (best.syncedLyrics?.trim()) {
            const parsed = parseLrc(best.syncedLyrics);
            if (parsed.lines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'simpmusic',
                    syncType: parsed.hasWordSync ? 'word' : 'line',
                    lines: splitBackgroundVocals(parsed.lines),
                    plainOverride: best.plainLyrics ?? best.plainLyric ?? null,
                    lrcOverride: best.syncedLyrics,
                    metadata: meta,
                });
            }
        }

        const plain = (best.plainLyrics ?? best.plainLyric)?.trim();
        if (plain) {
            const plainLines = parsePlainLyrics(plain);
            if (plainLines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'simpmusic',
                    syncType: 'unsynced',
                    lines: plainLines,
                    plainOverride: plain,
                    metadata: meta,
                });
            }
        }

        return null;
    } catch {
        return null;
    }
}

/* -------------------------------- Provider -------------------------------- */

/**
 * SimpMusic community lyrics adapter keyed strictly by YouTube `videoId`.
 */
export const simpMusicProvider: LyricsProvider = {
    info: {
        id: 'simpmusic',
        name: 'SimpMusic',
        description: 'YouTube video-ID keyed lyrics database supporting enhanced rich-sync and standard LRC.',
        configured: true,
        supports_word_sync: true,
        supports_line_sync: true,
        supports_plain: true,
        supports_search: false,
        supports_get_by_id: true,
        requires_video_id: true,
    },

    async getLyrics(query: LyricsQuery): Promise<Lyrics | null> {
        if (!query.videoId) return null;
        return fetchSimpMusicByVideoId(query.videoId, query.durationMs, query);
    },

    async getById(id: string): Promise<Lyrics | null> {
        const trimmed = id.trim();
        if (!trimmed) {
            throw new AppError('[SimpMusic] YouTube video ID is required', 400);
        }
        return fetchSimpMusicByVideoId(trimmed);
    },
};
