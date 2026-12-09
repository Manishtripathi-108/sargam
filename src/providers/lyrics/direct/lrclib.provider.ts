import { env } from '../../../config/env';
import type {
    LyricLine,
    LyricsSearchCandidate,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../../types/core/lyrics.model';
import type { LrcLibApiRecord } from '../../../types/lyrics';
import {
    buildNormalizedLyrics,
    canServeLyricsFormat,
    parseLrc,
    parseLrcLibFile,
    parsePlainLyrics,
    scoreTrackMatch,
    simplifyTrackName,
    splitBackgroundVocals,
} from '../../../utils/lyrics';
import { createLyricsClient } from '../lyrics.http';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import LRCLIB_ROUTES from './lrclib.routes';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 15_000;

const client = createLyricsClient({
    browserHeaders: false,
    headers: {
        Accept: 'application/json',
        'User-Agent': `${env.APP_NAME}/1.0.0 (${env.APP_URL})`,
    },
});

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string {
    const raw = (env.LRCLIB_BASE_URL ?? LRCLIB_ROUTES.BASE).trim().replace(/\/$/, '');
    return raw.endsWith('/api') ? raw : `${raw}/api`;
}

function getRecordSyncLevels(record: LrcLibApiRecord): LyricsSyncLevel[] {
    const levels: LyricsSyncLevel[] = [];
    if (record.hasWordSync || record.lyricsfile?.includes('words:')) levels.push('word');
    if (record.syncedLyrics?.trim()) levels.push('line');
    if (record.plainLyrics?.trim()) levels.push('unsynced');
    return levels.length > 0 ? levels : ['unsynced'];
}

function mapLrcLibRecord(record: LrcLibApiRecord): NormalizedLyricsDocument | null {
    const durationMs =
        typeof record.duration === 'number' && record.duration > 0 ? Math.round(record.duration * 1_000) : undefined;
    const baseMeta = {
        provider_id: String(record.id),
        title: record.trackName,
        artist: record.artistName,
        ...(record.albumName ? { album: record.albumName } : {}),
        ...(durationMs ? { duration_ms: durationMs } : {}),
    };

    // Prefer LRCLIB v1 `lyricsfile` YAML word/syllable sync when supplied.
    if (record.lyricsfile && (record.hasWordSync || record.lyricsfile.includes('words:'))) {
        const parsedFile = parseLrcLibFile(record.lyricsfile);
        if (parsedFile && parsedFile.lines.length > 0) {
            return buildNormalizedLyrics({
                provider: 'lrclib',
                syncLevel: parsedFile.syllableSynced ? 'syllable' : 'word',
                lines: parsedFile.lines,
                instrumental: Boolean(record.instrumental),
                plainText: record.plainLyrics,
                lrcText: record.syncedLyrics,
                metadata: {
                    ...baseMeta,
                    ...(parsedFile.durationMs ? { duration_ms: parsedFile.durationMs } : {}),
                },
            });
        }
    }

    if (record.syncedLyrics?.trim()) {
        const parsedLrc = parseLrc(record.syncedLyrics);
        if (parsedLrc.lines.length > 0) {
            const lines: LyricLine[] = splitBackgroundVocals(parsedLrc.lines);
            return buildNormalizedLyrics({
                provider: 'lrclib',
                syncLevel: parsedLrc.hasWordSync ? 'word' : 'line',
                lines,
                instrumental: Boolean(record.instrumental),
                plainText: record.plainLyrics,
                lrcText: record.syncedLyrics,
                metadata: baseMeta,
            });
        }
    }

    if (record.plainLyrics?.trim()) {
        const lines = parsePlainLyrics(record.plainLyrics);
        if (lines.length > 0) {
            return buildNormalizedLyrics({
                provider: 'lrclib',
                syncLevel: 'unsynced',
                lines,
                instrumental: Boolean(record.instrumental),
                plainText: record.plainLyrics,
                metadata: baseMeta,
            });
        }
    }

    if (record.instrumental) {
        return buildNormalizedLyrics({
            provider: 'lrclib',
            syncLevel: 'unsynced',
            lines: [],
            instrumental: true,
            metadata: baseMeta,
        });
    }

    return null;
}

async function fetchExact(
    query: LyricsQuery,
    trackName: string,
    signal?: AbortSignal
): Promise<LrcLibApiRecord | null> {
    const params: Record<string, string | number> = {
        track_name: trackName,
        artist_name: query.artist,
    };
    if (query.album) params.album_name = query.album;
    if (query.durationMs && query.durationMs > 0) params.duration = Math.round(query.durationMs / 1_000);

    try {
        const res = await client.get<LrcLibApiRecord>(`${getBaseUrl()}${LRCLIB_ROUTES.GET}`, {
            params,
            signal,
        });
        return res.data?.id ? res.data : null;
    } catch {
        return null;
    }
}

async function searchRaw(
    params: { q?: string; trackName?: string; artistName?: string },
    signal?: AbortSignal
): Promise<LrcLibApiRecord[]> {
    const queryParams: Record<string, string> = {};
    if (params.q) queryParams.q = params.q;
    if (params.trackName) queryParams.track_name = params.trackName;
    if (params.artistName) queryParams.artist_name = params.artistName;

    try {
        const res = await client.get<LrcLibApiRecord[]>(`${getBaseUrl()}${LRCLIB_ROUTES.SEARCH}`, {
            params: queryParams,
            signal,
        });
        return Array.isArray(res.data) ? res.data : [];
    } catch {
        return [];
    }
}

function normalizeMatchText(value: string): string {
    const normalized = value.normalize('NFKC').toLowerCase().trim();
    return normalized.replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim() || normalized;
}

function splitArtists(value: string): string[] {
    return value
        .split(/[,;&]|\s+(?:\/|feat\.?|ft\.?|featuring|x)\s+/i)
        .map(normalizeMatchText)
        .filter(Boolean);
}

function pickBestCandidate(records: LrcLibApiRecord[], query: LyricsQuery): NormalizedLyricsDocument | null {
    const title = normalizeMatchText(simplifyTrackName(query.title));
    const artists = splitArtists(query.artist);
    let best: NormalizedLyricsDocument | null = null;
    let bestScore = -Infinity;

    for (const rec of records) {
        if (!rec.trackName || !rec.artistName || !title) continue;
        const matchingTitle = normalizeMatchText(simplifyTrackName(rec.trackName)) === title;
        const matchingArtist = splitArtists(rec.artistName).some((artist) => artists.includes(artist));
        if (!matchingTitle || !matchingArtist) continue;

        const recDurationMs = typeof rec.duration === 'number' && rec.duration > 0 ? rec.duration * 1_000 : null;
        const differsInDuration = Boolean(
            query.durationMs && recDurationMs && Math.abs(recDurationMs - query.durationMs) > MAX_DURATION_DELTA_MS
        );
        if (differsInDuration) continue;
        const doc = mapLrcLibRecord(rec);
        if (!doc || !canServeLyricsFormat(doc, query.format)) continue;

        let score = scoreTrackMatch({
            candidateTitle: rec.trackName,
            candidateArtist: rec.artistName,
            candidateAlbum: rec.albumName,
            candidateDurationMs: recDurationMs,
            queryTitle: query.title,
            queryArtist: query.artist,
            queryAlbum: query.album,
            queryDurationMs: query.durationMs,
        });

        // Prefer sync granularity matching requested format (`elrc` prefers word sync, `lrc`/`structured` prefer synced).
        if (doc.sync_level === 'word' || doc.sync_level === 'syllable') score += query.format === 'elrc' ? 40 : 25;
        else if (doc.sync_level === 'line') score += 15;
        else if (rec.plainLyrics?.trim()) score += 5;

        if (score > bestScore) {
            bestScore = score;
            best = doc;
        }
    }

    return best;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct keyless LRCLIB provider (`lrclib.net/api`) supporting line-synced LRC,
 * plain lyrics, instrumental markers, v1 `lyricsfile` word timing, and search.
 */
export const lrclibProvider: LyricsProvider = {
    id: 'lrclib',
    name: 'LRCLIB',
    tier: 'direct',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => true,

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const exact = await fetchExact(query, query.title, signal);
        if (exact) {
            const mapped = mapLrcLibRecord(exact);
            if (mapped && canServeLyricsFormat(mapped, query.format)) return mapped;
        }

        const simplified = simplifyTrackName(query.title);
        if (simplified !== query.title) {
            const simplifiedExact = await fetchExact(query, simplified, signal);
            if (simplifiedExact) {
                const mapped = mapLrcLibRecord(simplifiedExact);
                if (mapped && canServeLyricsFormat(mapped, query.format)) return mapped;
            }
        }

        const candidates = await searchRaw({ trackName: query.title, artistName: query.artist }, signal);
        const best = pickBestCandidate(candidates, query);
        if (best || signal?.aborted) return best;

        const broaderCandidates = await searchRaw({ q: `${simplified} ${query.artist}`.trim() }, signal);
        return pickBestCandidate(broaderCandidates, query);
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        let records = query.artist
            ? await searchRaw({ trackName: query.q, artistName: query.artist }, signal)
            : await searchRaw({ q: query.q }, signal);

        if (records.length === 0 && query.artist) {
            records = await searchRaw({ q: `${query.q} ${query.artist}` }, signal);
        }
        return records
            .filter((rec) => Boolean(rec.trackName && rec.artistName))
            .map((rec) => {
                const durationMs =
                    typeof rec.duration === 'number' && rec.duration > 0 ? Math.round(rec.duration * 1_000) : undefined;
                return {
                    id: String(rec.id),
                    provider: 'lrclib',
                    title: rec.trackName,
                    artist: rec.artistName,
                    ...(rec.albumName ? { album: rec.albumName } : {}),
                    ...(durationMs ? { duration_ms: durationMs } : {}),
                    ...(rec.instrumental ? { instrumental: true } : {}),
                    sync_levels: getRecordSyncLevels(rec),
                };
            });
    },
};
