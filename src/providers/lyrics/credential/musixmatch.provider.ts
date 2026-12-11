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
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import { createHmac } from 'node:crypto';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 12_000;
const SESSION_TOKEN_TTL_MS = 15 * 60 * 1_000;
const AUTO_SECRET_TTL_MS = 6 * 60 * 60 * 1_000;
const MXM_WEB_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MXM_CHUNK_REGEX = /src="([^"]+\.js[^"]*)"/g;
const MXM_SECRET_EXPR_REGEX = /from\(\s*"([^"]+)"\s*\.split\(\s*""\s*\)\.reverse\(\)\.join\(\s*""\s*\)/;

let cachedAutoSecret: { key: Buffer; expiresAt: number } | null = null;
let cachedSession: { cacheKey: string; token: string; expiresAt: number } | null = null;

const client = createLyricsClient({
    browserHeaders: false,
    headers: {
        Accept: 'application/json',
        'User-Agent': MXM_WEB_UA,
        Origin: LYRICS_ROUTES.MUSIXMATCH.WEB_ORIGIN,
        Referer: `${LYRICS_ROUTES.MUSIXMATCH.WEB_ORIGIN}/`,
        Cookie: 'mxm_bab=AB',
    },
});

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string {
    return LYRICS_ROUTES.MUSIXMATCH.BASE.replace(/\/$/, '');
}

function getAppId(): string {
    return env.MUSIXMATCH_APP_ID ?? LYRICS_ROUTES.MUSIXMATCH.APP_ID;
}

export function decodeMusixmatchReversedSecret(encodedReversed: string): string | null {
    try {
        const reversed = encodedReversed.split('').reverse().join('');
        const decoded = Buffer.from(reversed, 'base64').toString('utf8').trim();
        return decoded.length > 0 ? decoded : null;
    } catch {
        return null;
    }
}

async function resolveSigningKey(signal?: AbortSignal): Promise<Buffer | null> {
    const secret = env.MUSIXMATCH_SECRET;
    if (secret !== 'auto') return secret ?? null;

    if (cachedAutoSecret && cachedAutoSecret.expiresAt > Date.now()) {
        return cachedAutoSecret.key;
    }

    try {
        const pageRes = await client.get<string>(LYRICS_ROUTES.MUSIXMATCH.SEARCH_PAGE, {
            responseType: 'text',
            signal,
        });
        if (typeof pageRes.data !== 'string') return null;

        const chunkUrls = Array.from(pageRes.data.matchAll(MXM_CHUNK_REGEX), (m) => m[1]).filter(
            (u) => u.includes('/chunks/') || u.includes('_app-')
        );

        for (const chunkUrl of chunkUrls) {
            if (signal?.aborted) return null;
            const resolvedUrl = chunkUrl.startsWith('http')
                ? chunkUrl
                : `${LYRICS_ROUTES.MUSIXMATCH.WEB_ORIGIN}${chunkUrl}`;
            try {
                const jsRes = await client.get<string>(resolvedUrl, { responseType: 'text', signal });
                const exprMatch = typeof jsRes.data === 'string' ? jsRes.data.match(MXM_SECRET_EXPR_REGEX) : null;
                if (!exprMatch?.[1]) continue;

                const decoded = decodeMusixmatchReversedSecret(exprMatch[1]);
                if (!decoded) continue;

                const key = Buffer.from(decoded, 'utf8');
                cachedAutoSecret = { key, expiresAt: Date.now() + AUTO_SECRET_TTL_MS };
                return key;
            } catch {
                // Skip failing chunk and inspect next bundle asset.
            }
        }
    } catch {
        return null;
    }

    return null;
}

function buildSignedUrl(path: string, params: Record<string, string>, secretKey: Buffer): string {
    const query = new URLSearchParams(params);
    const rawUrl = `${getBaseUrl()}${path}?${query.toString()}`;

    const now = new Date();
    const utcDate = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(
        now.getUTCDate()
    ).padStart(2, '0')}`;
    const digest = createHmac('sha256', secretKey).update(`${rawUrl}${utcDate}`).digest('base64');
    return `${rawUrl}&signature=${encodeURIComponent(digest)}&signature_protocol=sha256`;
}

async function fetchSessionToken(signal?: AbortSignal): Promise<{ token: string; secretKey: Buffer } | null> {
    const secretKey = await resolveSigningKey(signal);
    if (!secretKey || signal?.aborted) return null;

    const cacheKey = `${getBaseUrl()}|${getAppId()}|${secretKey.toString('hex')}`;
    if (cachedSession && cachedSession.cacheKey === cacheKey && cachedSession.expiresAt > Date.now()) {
        return { token: cachedSession.token, secretKey };
    }

    try {
        const res = await client.get<MusixmatchEnvelope<{ user_token?: string }>>(
            buildSignedUrl(LYRICS_ROUTES.MUSIXMATCH.TOKEN_GET, { app_id: getAppId() }, secretKey),
            { signal }
        );
        const token = res.data?.message?.body?.user_token;
        if (!token || /^0+$/.test(token)) return null;

        cachedSession = { cacheKey, token, expiresAt: Date.now() + SESSION_TOKEN_TTL_MS };
        return { token, secretKey };
    } catch {
        return null;
    }
}

async function signedGet<T>(
    path: string,
    session: { token: string; secretKey: Buffer },
    params: Record<string, string>,
    signal?: AbortSignal
): Promise<T | null> {
    try {
        const url = buildSignedUrl(
            path,
            { ...params, app_id: getAppId(), usertoken: session.token },
            session.secretKey
        );
        const res = await client.get<MusixmatchEnvelope<T>>(url, { signal });
        const statusCode = res.data?.message?.header?.status_code;
        if (statusCode === 401 || statusCode === 403) {
            cachedSession = null;
            return null;
        }
        return statusCode === 200 ? (res.data.message?.body ?? null) : null;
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
 * Direct Musixmatch web-client provider (`www.musixmatch.com` / `apic.musixmatch.com`) active only
 * when HMAC signing key `MUSIXMATCH_SECRET` is configured (or set to `auto`).
 */
export const musixmatchProvider: LyricsProvider = {
    id: 'musixmatch',
    name: 'Musixmatch',
    tier: 'credential',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => Boolean(env.MUSIXMATCH_SECRET),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const session = await fetchSessionToken(signal);
        if (!session || signal?.aborted) return null;

        const searchBody = await signedGet<{ track_list?: Array<{ track?: MusixmatchTrack }> }>(
            LYRICS_ROUTES.MUSIXMATCH.TRACK_SEARCH,
            session,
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
                    LYRICS_ROUTES.MUSIXMATCH.TRACK_RICHSYNC,
                    session,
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
                    LYRICS_ROUTES.MUSIXMATCH.TRACK_SUBTITLE,
                    session,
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
                }>(LYRICS_ROUTES.MUSIXMATCH.TRACK_LYRICS, session, { track_id: trackId }, requestSignal);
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
        const session = await fetchSessionToken(signal);
        if (!session || signal?.aborted) return [];

        const searchBody = await signedGet<{ track_list?: Array<{ track?: MusixmatchTrack }> }>(
            LYRICS_ROUTES.MUSIXMATCH.TRACK_SEARCH,
            session,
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
