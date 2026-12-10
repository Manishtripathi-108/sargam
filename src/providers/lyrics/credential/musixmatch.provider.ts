import { env } from '../../../config/env';
import type {
    LyricLine,
    LyricWord,
    LyricsSearchCandidate,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../../types/core/lyrics.model';
import type {
    MusixmatchEnvelope,
    MusixmatchRichSyncLine,
    MusixmatchSubtitleItem,
    MusixmatchTrack,
} from '../../../types/lyrics';
import {
    buildNormalizedLyrics,
    durationFromSeconds,
    markInstrumentalGaps,
    parsePlainLyrics,
    scoreTrackMatch,
    splitBackgroundVocals,
} from '../../../utils/lyrics';
import { createLyricsClient, firstPreferred, type LyricsAttempt } from '../lyrics.http';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import MUSIXMATCH_ROUTES from './musixmatch.routes';
import { createHmac } from 'node:crypto';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 12_000;

const client = createLyricsClient();

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string {
    return (env.MUSIXMATCH_BASE_URL ?? MUSIXMATCH_ROUTES.BASE).replace(/\/$/, '');
}

function buildSignedUrl(path: string, params: Record<string, string>): string {
    const query = new URLSearchParams(params);
    const rawUrl = `${getBaseUrl()}${path}?${query.toString()}`;
    const secret = env.MUSIXMATCH_SECRET;
    if (!secret) return rawUrl;

    const now = new Date();
    const utcDate = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
        now.getUTCDate()
    ).padStart(2, '0')}`;
    const digest = createHmac('sha256', secret).update(`${rawUrl}${utcDate}`).digest('base64');
    return `${rawUrl}&signature=${encodeURIComponent(digest)}&signature_protocol=sha256`;
}

async function fetchSessionToken(signal?: AbortSignal): Promise<string | null> {
    if (!env.MUSIXMATCH_SECRET) return null;

    try {
        const res = await client.get<MusixmatchEnvelope<{ user_token?: string }>>(
            buildSignedUrl(MUSIXMATCH_ROUTES.TOKEN_GET, { app_id: MUSIXMATCH_ROUTES.APP_ID }),
            { signal }
        );
        return res.data?.message?.body?.user_token ?? null;
    } catch {
        return null;
    }
}

async function signedGet<T>(
    path: string,
    token: string,
    params: Record<string, string>,
    signal?: AbortSignal
): Promise<T | null> {
    try {
        const url = buildSignedUrl(path, { ...params, app_id: MUSIXMATCH_ROUTES.APP_ID, usertoken: token });
        const res = await client.get<MusixmatchEnvelope<T>>(url, { signal });
        return res.data?.message?.header?.status_code === 200 ? (res.data.message?.body ?? null) : null;
    } catch {
        return null;
    }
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
    for (const item of rawLines as MusixmatchRichSyncLine[]) {
        if (typeof item.ts !== 'number') continue;
        const lineStartMs = Math.round(item.ts * 1_000);
        const lineEndMs = typeof item.te === 'number' ? Math.round(item.te * 1_000) : lineStartMs + 800;

        const tokens = (item.l ?? []).filter(
            (w): w is { c: string; o: number } =>
                typeof w.c === 'string' && w.c.trim().length > 0 && typeof w.o === 'number'
        );
        // RichSync stores word starts as offsets from the line. Each word ends at the next start or the line end.
        const words: LyricWord[] = tokens.map((tok, idx) => {
            const startMs = lineStartMs + Math.round(tok.o * 1_000);
            const nextStart = idx + 1 < tokens.length ? lineStartMs + Math.round(tokens[idx + 1].o * 1_000) : lineEndMs;
            return {
                text: tok.c.trim(),
                start_ms: startMs,
                end_ms: Math.max(startMs, nextStart),
            };
        });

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
    for (const row of rows as MusixmatchSubtitleItem[]) {
        const text = row.text?.trim() ?? '';
        const totalSec = row.time?.total;
        if (!text || typeof totalSec !== 'number') continue;
        lines.push({ text, start_ms: Math.round(totalSec * 1_000) });
    }

    return splitBackgroundVocals(lines);
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct Musixmatch web-client provider (`apic.musixmatch.com`) active only
 * when HMAC signing key `MUSIXMATCH_SECRET` is configured.
 */
export const musixmatchProvider: LyricsProvider = {
    id: 'musixmatch',
    name: 'Musixmatch',
    tier: 'credential',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => Boolean(env.MUSIXMATCH_SECRET),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const token = await fetchSessionToken(signal);
        if (!token || signal?.aborted) return null;

        const searchBody = await signedGet<{ track_list?: Array<{ track?: MusixmatchTrack }> }>(
            MUSIXMATCH_ROUTES.TRACK_SEARCH,
            token,
            {
                q_track: query.title,
                q_artist: query.artist,
                f_has_lyrics: '1',
                s_track_rating: 'desc',
                quorum_factor: '1',
                page_size: '10',
                page: '1',
            },
            signal
        );

        const tracks = (searchBody?.track_list ?? [])
            .map((entry) => entry.track)
            .filter((track): track is MusixmatchTrack => Boolean(track?.track_id));

        let best: MusixmatchTrack | null = null;
        let bestScore = -Infinity;

        for (const track of tracks) {
            const trackDurMs = durationFromSeconds(track.track_length);
            if (
                query.durationMs !== undefined &&
                trackDurMs &&
                Math.abs(trackDurMs - query.durationMs) > MAX_DURATION_DELTA_MS
            ) {
                continue;
            }

            let score = scoreTrackMatch({
                candidateTitle: track.track_name,
                candidateArtist: track.artist_name,
                candidateAlbum: track.album_name,
                candidateDurationMs: trackDurMs,
                queryTitle: query.title,
                queryArtist: query.artist,
                queryAlbum: query.album,
                queryDurationMs: query.durationMs,
            });
            if (track.has_richsync === 1) score += 25;
            else if (track.has_subtitles === 1) score += 15;
            else if (track.has_lyrics === 1) score += 5;

            if (score > bestScore) {
                bestScore = score;
                best = track;
            }
        }

        if (!best || signal?.aborted) return null;

        const trackId = String(best.track_id);
        const durationMs = durationFromSeconds(best.track_length);
        const baseMeta = {
            provider_id: trackId,
            title: best.track_name,
            artist: best.artist_name,
            ...(best.album_name ? { album: best.album_name } : {}),
            ...(durationMs ? { duration_ms: durationMs } : {}),
        };

        const attempts: LyricsAttempt<NormalizedLyricsDocument>[] = [];
        if (best.has_richsync === 1)
            attempts.push(async (requestSignal) => {
                const rich = await signedGet<{ richsync?: { richsync_body?: string } }>(
                    MUSIXMATCH_ROUTES.TRACK_RICHSYNC,
                    token,
                    { track_id: trackId },
                    requestSignal
                );
                const rawRich = rich?.richsync?.richsync_body;
                if (rawRich) {
                    const lines = parseRichSyncBody(rawRich);
                    if (lines.length > 0) {
                        return buildNormalizedLyrics({
                            provider: 'musixmatch',
                            syncLevel: 'word',
                            lines,
                            metadata: baseMeta,
                        });
                    }
                }
                return null;
            });

        if (best.has_subtitles === 1)
            attempts.push(async (requestSignal) => {
                const sub = await signedGet<{ subtitle?: { subtitle_body?: string } }>(
                    MUSIXMATCH_ROUTES.TRACK_SUBTITLE,
                    token,
                    { track_id: trackId, subtitle_format: 'mxm' },
                    requestSignal
                );
                const rawSub = sub?.subtitle?.subtitle_body;
                if (rawSub) {
                    const lines = parseSubtitleBody(rawSub);
                    if (lines.length > 0) {
                        return buildNormalizedLyrics({
                            provider: 'musixmatch',
                            syncLevel: 'line',
                            lines,
                            metadata: baseMeta,
                        });
                    }
                }
                return null;
            });

        if (best.has_lyrics === 1)
            attempts.push(async (requestSignal) => {
                const lyr = await signedGet<{
                    lyrics?: { lyrics_body?: string; lyrics_copyright?: string; instrumental?: number };
                }>(MUSIXMATCH_ROUTES.TRACK_LYRICS, token, { track_id: trackId }, requestSignal);
                const rawPlain = lyr?.lyrics?.lyrics_body?.trim() ?? '';
                const isInstrumental = lyr?.lyrics?.instrumental === 1;
                if (rawPlain || isInstrumental) {
                    return buildNormalizedLyrics({
                        provider: 'musixmatch',
                        syncLevel: 'unsynced',
                        lines: rawPlain ? parsePlainLyrics(rawPlain) : [],
                        instrumental: isInstrumental,
                        plainText: rawPlain || undefined,
                        metadata: {
                            ...baseMeta,
                            ...(lyr?.lyrics?.lyrics_copyright ? { copyright: lyr.lyrics.lyrics_copyright } : {}),
                        },
                    });
                }
                return null;
            });

        return firstPreferred(attempts, signal);
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        const token = await fetchSessionToken(signal);
        if (!token || signal?.aborted) return [];

        const searchBody = await signedGet<{ track_list?: Array<{ track?: MusixmatchTrack }> }>(
            MUSIXMATCH_ROUTES.TRACK_SEARCH,
            token,
            {
                q: query.q,
                ...(query.artist ? { q_artist: query.artist } : {}),
                f_has_lyrics: '1',
                s_track_rating: 'desc',
                quorum_factor: '1',
                page_size: '10',
                page: '1',
            },
            signal
        );

        return (searchBody?.track_list ?? [])
            .map((entry) => entry.track)
            .filter((track): track is MusixmatchTrack => Boolean(track?.track_id))
            .map((track) => {
                const syncLevels: LyricsSyncLevel[] = [];
                if (track.has_richsync === 1) syncLevels.push('word');
                if (track.has_subtitles === 1) syncLevels.push('line');
                if (track.has_lyrics === 1) syncLevels.push('unsynced');

                return {
                    id: String(track.track_id),
                    provider: 'musixmatch',
                    title: track.track_name,
                    artist: track.artist_name,
                    ...(track.album_name ? { album: track.album_name } : {}),
                    duration_ms: durationFromSeconds(track.track_length),
                    sync_levels: syncLevels.length > 0 ? syncLevels : ['unsynced'],
                };
            });
    },
};
