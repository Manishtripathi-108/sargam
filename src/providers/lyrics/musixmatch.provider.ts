import { env } from '../../config/env';
import type { LyricLine, LyricWord, Lyrics, LyricsSearchItem } from '../../types/core/lyrics.model';
import { AppError } from '../../utils/error.utils';
import {
    buildUnifiedLyrics,
    markInstrumentalGaps,
    parsePlainLyrics,
    scoreTrackMatch,
    splitBackgroundVocals,
} from '../../utils/lyrics.utils';
import { createLyricsHttpClient } from './lyrics.http';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from './lyrics.types';
import { createHmac } from 'node:crypto';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_MUSIXMATCH_BASE_URL = 'https://apic.musixmatch.com/ws/1.1';
const MUSIXMATCH_APP_ID = 'web-desktop-app-v1.0';
const MAX_DURATION_DELTA_MS = 12_000;

let cachedToken: string | null = null;
let tokenInFlight: Promise<string | null> | null = null;
const client = createLyricsHttpClient();

/* --------------------------------- Types ---------------------------------- */

type MusixmatchTrack = {
    track_id: number;
    track_name: string;
    artist_name: string;
    album_name?: string;
    track_length?: number;
    has_lyrics?: number;
    has_subtitles?: number;
    has_richsync?: number;
};

type MusixmatchEnvelope<T> = {
    message?: {
        header?: { status_code?: number };
        body?: T;
    };
};

type MxmSubtitleItem = {
    text?: string;
    time?: { total?: number };
};

type MxmRichSyncLine = {
    ts?: number;
    te?: number;
    x?: string;
    l?: Array<{ c?: string; o?: number }>;
};

/* -------------------------------- Helpers --------------------------------- */

function isConfigured(): boolean {
    return Boolean(env.MUSIXMATCH_SECRET);
}

function getBaseUrl(): string {
    return (env.MUSIXMATCH_BASE_URL ?? DEFAULT_MUSIXMATCH_BASE_URL).replace(/\/$/, '');
}

function buildQueryUrl(path: string, params: Record<string, string>): string {
    const search = new URLSearchParams(params);
    return `${getBaseUrl()}${path}?${search.toString()}`;
}

function signUrl(rawUrl: string): string {
    const secret = env.MUSIXMATCH_SECRET;
    if (!secret) return rawUrl;

    const now = new Date();
    const utcDate = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
        now.getUTCDate()
    ).padStart(2, '0')}`;

    const digest = createHmac('sha256', secret).update(`${rawUrl}${utcDate}`).digest('base64');
    return `${rawUrl}&signature=${encodeURIComponent(digest)}&signature_protocol=sha256`;
}

async function fetchSessionToken(): Promise<string | null> {
    if (!isConfigured()) return null;

    try {
        const signed = signUrl(buildQueryUrl('/token.get', { app_id: MUSIXMATCH_APP_ID }));
        const res = await client.get<MusixmatchEnvelope<{ user_token?: string }>>(signed);
        const token = res.data?.message?.body?.user_token ?? null;
        cachedToken = token;
        return token;
    } catch {
        return null;
    }
}

async function getToken(): Promise<string | null> {
    if (cachedToken) return cachedToken;
    tokenInFlight ??= fetchSessionToken().finally(() => {
        tokenInFlight = null;
    });
    return tokenInFlight;
}

async function signedGet<T>(path: string, buildParams: (token: string) => Record<string, string>): Promise<T | null> {
    const token = await getToken();
    if (!token) return null;

    const invoke = async (tok: string): Promise<MusixmatchEnvelope<T> | null> => {
        try {
            const url = signUrl(buildQueryUrl(path, buildParams(tok)));
            const res = await client.get<MusixmatchEnvelope<T>>(url);
            return res.data ?? null;
        } catch {
            return null;
        }
    };

    const first = await invoke(token);
    const status = first?.message?.header?.status_code;
    if (status === 401 || status === 402) {
        cachedToken = null;
        const fresh = await getToken();
        if (!fresh) return null;
        const retry = await invoke(fresh);
        return retry?.message?.header?.status_code === 200 ? (retry.message?.body ?? null) : null;
    }

    return status === 200 ? (first?.message?.body ?? null) : null;
}

async function searchTracks(params: {
    q?: string;
    track?: string;
    artist?: string;
    limit?: number;
    page?: number;
}): Promise<MusixmatchTrack[]> {
    const body = await signedGet<{ track_list?: Array<{ track?: MusixmatchTrack }> }>('/track.search', (token) => ({
        app_id: MUSIXMATCH_APP_ID,
        ...(params.q ? { q: params.q } : {}),
        ...(params.track ? { q_track: params.track } : {}),
        ...(params.artist ? { q_artist: params.artist } : {}),
        f_has_lyrics: '1',
        s_track_rating: 'desc',
        quorum_factor: '1',
        page_size: String(params.limit ?? 10),
        page: String(params.page ?? 1),
        usertoken: token,
    }));

    return (body?.track_list ?? [])
        .map((item) => item.track)
        .filter((track): track is MusixmatchTrack => Boolean(track?.track_id));
}

function parseRichSyncBody(richsyncBody: string): LyricLine[] {
    let rawLines: unknown;
    try {
        rawLines = JSON.parse(richsyncBody);
    } catch {
        return [];
    }
    if (!Array.isArray(rawLines)) return [];

    const parsed: LyricLine[] = [];
    for (const item of rawLines as MxmRichSyncLine[]) {
        if (typeof item.ts !== 'number') continue;
        const lineStartMs = Math.round(item.ts * 1_000);
        const lineEndMs = typeof item.te === 'number' ? Math.round(item.te * 1_000) : lineStartMs + 800;

        const tokens = (item.l ?? []).filter(
            (w) => typeof w.c === 'string' && w.c.trim().length > 0 && typeof w.o === 'number'
        );
        const words: LyricWord[] = [];

        for (let i = 0; i < tokens.length; i++) {
            const wordText = tokens[i].c!.trim();
            const startMs = lineStartMs + Math.round(tokens[i].o! * 1_000);
            const nextStart = i + 1 < tokens.length ? lineStartMs + Math.round(tokens[i + 1].o! * 1_000) : lineEndMs;
            words.push({
                text: wordText,
                start_ms: startMs,
                end_ms: Math.max(startMs, nextStart),
            });
        }

        const text = (item.x ?? '').trim() || words.map((w) => w.text).join(' ');
        if (!text) continue;

        parsed.push({
            text,
            start_ms: words[0]?.start_ms ?? lineStartMs,
            end_ms: words.length > 0 ? words[words.length - 1].end_ms : lineEndMs,
            ...(words.length > 0 ? { words } : {}),
        });
    }

    return markInstrumentalGaps(splitBackgroundVocals(parsed));
}

function parseSubtitleBody(subtitleBody: string): LyricLine[] {
    let rows: unknown;
    try {
        rows = JSON.parse(subtitleBody);
    } catch {
        return [];
    }
    if (!Array.isArray(rows)) return [];

    const lines: LyricLine[] = [];
    for (const row of rows as MxmSubtitleItem[]) {
        const text = row.text?.trim() ?? '';
        const totalSec = row.time?.total;
        if (!text || typeof totalSec !== 'number') continue;
        lines.push({
            text,
            start_ms: Math.round(totalSec * 1_000),
            end_ms: null,
        });
    }

    return splitBackgroundVocals(lines);
}

async function resolveLyricsForTrack(track: MusixmatchTrack): Promise<Lyrics | null> {
    const trackId = String(track.track_id);
    const durationMs =
        typeof track.track_length === 'number' && track.track_length > 0 ? track.track_length * 1_000 : null;
    const baseMeta = {
        provider_id: trackId,
        upstream_source: 'Musixmatch',
        track_name: track.track_name,
        artist_name: track.artist_name,
        album_name: track.album_name ?? null,
        duration_ms: durationMs,
    };

    // 1. Word-synced richsync when available.
    if (track.has_richsync === 1) {
        const richBody = await signedGet<{ richsync?: { richsync_body?: string } }>('/track.richsync.get', (token) => ({
            app_id: MUSIXMATCH_APP_ID,
            track_id: trackId,
            usertoken: token,
        }));
        const rawRich = richBody?.richsync?.richsync_body;
        if (rawRich) {
            const lines = parseRichSyncBody(rawRich);
            if (lines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'musixmatch',
                    syncType: 'word',
                    lines,
                    metadata: baseMeta,
                });
            }
        }
    }

    // 2. Line-synced subtitles (`mxm` JSON).
    if (track.has_subtitles === 1) {
        const subBody = await signedGet<{ subtitle?: { subtitle_body?: string } }>('/track.subtitle.get', (token) => ({
            app_id: MUSIXMATCH_APP_ID,
            track_id: trackId,
            subtitle_format: 'mxm',
            usertoken: token,
        }));
        const rawSub = subBody?.subtitle?.subtitle_body;
        if (rawSub) {
            const lines = parseSubtitleBody(rawSub);
            if (lines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'musixmatch',
                    syncType: 'line',
                    lines,
                    metadata: baseMeta,
                });
            }
        }
    }

    // 3. Plain lyrics fallback.
    if (track.has_lyrics === 1) {
        const lyrBody = await signedGet<{
            lyrics?: { lyrics_body?: string; lyrics_copyright?: string; instrumental?: number };
        }>('/track.lyrics.get', (token) => ({
            app_id: MUSIXMATCH_APP_ID,
            track_id: trackId,
            usertoken: token,
        }));
        const rawLyrics = lyrBody?.lyrics?.lyrics_body?.trim() ?? '';
        const isInstr = lyrBody?.lyrics?.instrumental === 1;
        if (rawLyrics || isInstr) {
            return buildUnifiedLyrics({
                source: 'musixmatch',
                syncType: 'unsynced',
                lines: rawLyrics ? parsePlainLyrics(rawLyrics) : [],
                instrumental: isInstr,
                plainOverride: rawLyrics || null,
                metadata: {
                    ...baseMeta,
                    copyright: lyrBody?.lyrics?.lyrics_copyright ?? null,
                },
            });
        }
    }

    return null;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Musixmatch web-API adapter signed with `MUSIXMATCH_SECRET` (optional env config).
 * Supports rich word sync, line-synced subtitles, plain lyrics, search, and ID lookup.
 */
export const musixmatchProvider: LyricsProvider = {
    info: {
        id: 'musixmatch',
        name: 'Musixmatch',
        description:
            'HMAC-signed Musixmatch catalog supporting word sync, subtitles, and plain lyrics (requires MUSIXMATCH_SECRET).',
        get configured() {
            return isConfigured();
        },
        supports_word_sync: true,
        supports_line_sync: true,
        supports_plain: true,
        supports_search: true,
        supports_get_by_id: true,
        requires_video_id: false,
    },

    async getLyrics(query: LyricsQuery): Promise<Lyrics | null> {
        if (!isConfigured()) return null;

        const candidates = await searchTracks({ track: query.track, artist: query.artist, limit: 10 });
        if (candidates.length === 0) return null;

        let best: MusixmatchTrack | null = null;
        let bestScore = -Infinity;

        for (const cand of candidates) {
            const candDurationMs =
                typeof cand.track_length === 'number' && cand.track_length > 0 ? cand.track_length * 1_000 : null;
            if (
                query.durationMs &&
                query.durationMs > 0 &&
                candDurationMs &&
                Math.abs(candDurationMs - query.durationMs) > MAX_DURATION_DELTA_MS
            ) {
                continue;
            }

            let score = scoreTrackMatch({
                candidateTitle: cand.track_name,
                candidateArtist: cand.artist_name,
                candidateDurationMs: candDurationMs,
                queryTitle: query.track,
                queryArtist: query.artist,
                queryDurationMs: query.durationMs,
            });
            if (cand.has_richsync === 1) score += 25;
            else if (cand.has_subtitles === 1) score += 15;

            if (score > bestScore) {
                bestScore = score;
                best = cand;
            }
        }

        return best ? resolveLyricsForTrack(best) : null;
    },

    async getById(id: string): Promise<Lyrics | null> {
        if (!isConfigured()) return null;
        const trimmed = id.trim();
        if (!/^\d+$/.test(trimmed)) {
            throw new AppError('[Musixmatch] Track ID must be a positive integer', 400);
        }

        const body = await signedGet<{ track?: MusixmatchTrack }>('/track.get', (token) => ({
            app_id: MUSIXMATCH_APP_ID,
            track_id: trimmed,
            usertoken: token,
        }));
        return body?.track ? resolveLyricsForTrack(body.track) : null;
    },

    async search(query: LyricsSearchQuery): Promise<LyricsSearchItem[]> {
        if (!isConfigured()) return [];

        const page = Math.floor(query.offset / query.limit) + 1;
        const tracks = await searchTracks({
            q: query.q,
            track: query.track,
            artist: query.artist,
            limit: query.limit,
            page,
        });

        return tracks.map((track) => ({
            id: String(track.track_id),
            source: 'musixmatch',
            track_name: track.track_name,
            artist_name: track.artist_name,
            album_name: track.album_name ?? null,
            duration_ms:
                typeof track.track_length === 'number' && track.track_length > 0 ? track.track_length * 1_000 : null,
            instrumental: false,
            has_synced: track.has_subtitles === 1 || track.has_richsync === 1,
            has_word_sync: track.has_richsync === 1,
            has_plain: track.has_lyrics === 1,
            preview: null,
        }));
    },
};
