import { env } from '../../config/env';
import type { LyricLine, Lyrics, LyricsSearchItem, LyricsSyncType } from '../../types/core/lyrics.model';
import { AppError } from '../../utils/error.utils';
import {
    buildUnifiedLyrics,
    parseLrc,
    parseLrcLibFile,
    parsePlainLyrics,
    scoreTrackMatch,
    simplifyTrackName,
    splitBackgroundVocals,
} from '../../utils/lyrics.utils';
import { createLyricsHttpClient } from './lyrics.http';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from './lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_LRCLIB_BASE_URL = 'https://lrclib.net/api';
const MAX_DURATION_DELTA_MS = 15_000;

/* --------------------------------- Types ---------------------------------- */

type LrcLibApiRecord = {
    id: number;
    name?: string;
    trackName: string;
    artistName: string;
    albumName?: string | null;
    duration?: number | null;
    instrumental?: boolean;
    hasWordSync?: boolean;
    plainLyrics?: string | null;
    syncedLyrics?: string | null;
    lyricsfile?: string | null;
};

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string {
    const raw = (env.LRCLIB_BASE_URL ?? DEFAULT_LRCLIB_BASE_URL).trim().replace(/\/$/, '');
    return raw.endsWith('/api') ? raw : `${raw}/api`;
}

const client = createLyricsHttpClient();

function mapLrcLibRecord(record: LrcLibApiRecord): Lyrics | null {
    const durationMs =
        typeof record.duration === 'number' && record.duration > 0 ? Math.round(record.duration * 1_000) : null;
    const baseMeta = {
        provider_id: String(record.id),
        upstream_source: 'LRCLIB',
        track_name: record.trackName,
        artist_name: record.artistName,
        album_name: record.albumName ?? null,
        duration_ms: durationMs,
    };

    // 1. Prefer LRCLIB v1 `lyricsfile` word/syllable sync when present.
    if (record.lyricsfile && (record.hasWordSync || record.lyricsfile.includes('words:'))) {
        const parsedFile = parseLrcLibFile(record.lyricsfile);
        if (parsedFile && parsedFile.lines.length > 0) {
            const syncType: LyricsSyncType = parsedFile.syllableSynced ? 'syllable' : 'word';
            return buildUnifiedLyrics({
                source: 'lrclib',
                syncType,
                lines: parsedFile.lines,
                instrumental: Boolean(record.instrumental),
                plainOverride: record.plainLyrics ?? null,
                lrcOverride: record.syncedLyrics ?? null,
                metadata: {
                    ...baseMeta,
                    duration_ms: parsedFile.durationMs ?? durationMs,
                },
            });
        }
    }

    // 2. Standard (or enhanced A2) LRC line sync.
    if (record.syncedLyrics && record.syncedLyrics.trim()) {
        const parsedLrc = parseLrc(record.syncedLyrics);
        if (parsedLrc.lines.length > 0) {
            const lines: LyricLine[] = splitBackgroundVocals(parsedLrc.lines);
            const syncType: LyricsSyncType = parsedLrc.hasWordSync ? 'word' : 'line';
            return buildUnifiedLyrics({
                source: 'lrclib',
                syncType,
                lines,
                instrumental: Boolean(record.instrumental),
                plainOverride: record.plainLyrics ?? null,
                lrcOverride: record.syncedLyrics,
                metadata: baseMeta,
            });
        }
    }

    // 3. Plain text lyrics fallback.
    if (record.plainLyrics && record.plainLyrics.trim()) {
        const lines = parsePlainLyrics(record.plainLyrics);
        if (lines.length > 0) {
            return buildUnifiedLyrics({
                source: 'lrclib',
                syncType: 'unsynced',
                lines,
                instrumental: Boolean(record.instrumental),
                plainOverride: record.plainLyrics,
                metadata: baseMeta,
            });
        }
    }

    // 4. Explicit instrumental flag (track confirmed to have no vocals).
    if (record.instrumental) {
        return buildUnifiedLyrics({
            source: 'lrclib',
            syncType: 'unsynced',
            lines: [],
            instrumental: true,
            metadata: baseMeta,
        });
    }

    return null;
}

async function fetchExact(
    track: string,
    artist: string,
    album?: string,
    durationMs?: number
): Promise<LrcLibApiRecord | null> {
    const params: Record<string, string | number> = {
        track_name: track,
        artist_name: artist,
    };
    if (album) params.album_name = album;
    if (durationMs && durationMs > 0) params.duration = Math.round(durationMs / 1_000);

    try {
        const res = await client.get<LrcLibApiRecord>(`${getBaseUrl()}/get`, { params });
        return res.data?.id ? res.data : null;
    } catch {
        return null;
    }
}

async function searchRaw(params: { q?: string; trackName?: string; artistName?: string }): Promise<LrcLibApiRecord[]> {
    const queryParams: Record<string, string> = {};
    if (params.q) queryParams.q = params.q;
    if (params.trackName) queryParams.track_name = params.trackName;
    if (params.artistName) queryParams.artist_name = params.artistName;

    try {
        const res = await client.get<LrcLibApiRecord[]>(`${getBaseUrl()}/search`, { params: queryParams });
        return Array.isArray(res.data) ? res.data : [];
    } catch {
        return [];
    }
}

function pickBestCandidate(records: LrcLibApiRecord[], query: LyricsQuery): LrcLibApiRecord | null {
    let best: LrcLibApiRecord | null = null;
    let bestScore = -Infinity;

    for (const rec of records) {
        const hasAnyLyrics = Boolean(
            rec.lyricsfile || rec.syncedLyrics?.trim() || rec.plainLyrics?.trim() || rec.instrumental
        );
        if (!hasAnyLyrics) continue;

        const recDurationMs = typeof rec.duration === 'number' && rec.duration > 0 ? rec.duration * 1_000 : null;
        if (
            query.durationMs &&
            query.durationMs > 0 &&
            recDurationMs &&
            Math.abs(recDurationMs - query.durationMs) > MAX_DURATION_DELTA_MS
        ) {
            continue;
        }

        let score = scoreTrackMatch({
            candidateTitle: rec.trackName,
            candidateArtist: rec.artistName,
            candidateDurationMs: recDurationMs,
            queryTitle: query.track,
            queryArtist: query.artist,
            queryDurationMs: query.durationMs,
        });

        if (rec.hasWordSync || rec.lyricsfile) score += 25;
        else if (rec.syncedLyrics?.trim()) score += 15;
        else if (rec.plainLyrics?.trim()) score += 5;

        if (score > bestScore) {
            bestScore = score;
            best = rec;
        }
    }

    return best;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * LRCLIB adapter supporting exact metadata matching, ID lookup, fuzzy search,
 * synced LRC, plain lyrics, instrumental markers, and LRCLIB v1 word-sync (`lyricsfile`).
 */
export const lrclibProvider: LyricsProvider = {
    info: {
        id: 'lrclib',
        name: 'LRCLIB',
        description: 'Open community lyrics database with LRC, LRCLIB v1 word sync, plain lyrics, and search.',
        configured: true,
        supports_word_sync: true,
        supports_line_sync: true,
        supports_plain: true,
        supports_search: true,
        supports_get_by_id: true,
        requires_video_id: false,
    },

    async getLyrics(query: LyricsQuery): Promise<Lyrics | null> {
        if (query.artist) {
            const exact = await fetchExact(query.track, query.artist, query.album, query.durationMs);
            if (exact) {
                const mapped = mapLrcLibRecord(exact);
                if (mapped) return mapped;
            }
        }

        const primaryResults = await searchRaw(
            query.artist ? { trackName: query.track, artistName: query.artist } : { q: query.track }
        );
        const primaryBest = pickBestCandidate(primaryResults, query);
        if (primaryBest) {
            const mapped = mapLrcLibRecord(primaryBest);
            if (mapped) return mapped;
        }

        const simplified = simplifyTrackName(query.track);
        if (simplified !== query.track) {
            if (query.artist) {
                const exactSimple = await fetchExact(simplified, query.artist, query.album, query.durationMs);
                if (exactSimple) {
                    const mapped = mapLrcLibRecord(exactSimple);
                    if (mapped) return mapped;
                }
            }

            const simpleResults = await searchRaw(
                query.artist ? { trackName: simplified, artistName: query.artist } : { q: simplified }
            );
            const simpleBest = pickBestCandidate(simpleResults, { ...query, track: simplified });
            if (simpleBest) {
                const mapped = mapLrcLibRecord(simpleBest);
                if (mapped) return mapped;
            }
        }

        return null;
    },

    async getById(id: string): Promise<Lyrics | null> {
        const trimmed = id.trim();
        if (!/^\d+$/.test(trimmed)) {
            throw new AppError('[LRCLIB] Lyrics ID must be a positive integer', 400);
        }

        try {
            const res = await client.get<LrcLibApiRecord>(`${getBaseUrl()}/get/${trimmed}`);
            return res.data?.id ? mapLrcLibRecord(res.data) : null;
        } catch {
            return null;
        }
    },

    async search(query: LyricsSearchQuery): Promise<LyricsSearchItem[]> {
        const records = await searchRaw(
            query.q
                ? { q: query.q }
                : {
                      trackName: query.track,
                      artistName: query.artist,
                  }
        );

        return records.map((rec) => {
            const hasWordSync = Boolean(rec.hasWordSync || (rec.lyricsfile && rec.lyricsfile.includes('words:')));
            const rawPreview = rec.plainLyrics?.trim() || rec.syncedLyrics?.trim() || '';
            const preview = rawPreview ? rawPreview.split('\n').slice(0, 3).join(' / ').slice(0, 160) : null;

            return {
                id: String(rec.id),
                source: 'lrclib',
                track_name: rec.trackName,
                artist_name: rec.artistName,
                album_name: rec.albumName ?? null,
                duration_ms:
                    typeof rec.duration === 'number' && rec.duration > 0 ? Math.round(rec.duration * 1_000) : null,
                instrumental: Boolean(rec.instrumental),
                has_synced: Boolean(rec.syncedLyrics?.trim() || hasWordSync),
                has_word_sync: hasWordSync,
                has_plain: Boolean(rec.plainLyrics?.trim()),
                preview,
            };
        });
    },
};
