import { env } from '../../../config/env';
import type {
    LyricLine,
    LyricsSearchCandidate,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../../types/core/lyrics.model';
import type {
    SpotifyApiTokenResponse,
    SpotifyColorLyricsResponse,
    SpotifyLyricsLine,
    SpotifySearchResponse,
    SpotifyServerTimeResponse,
    SpotifyTrackItem,
    SpotifyWebTokenResponse,
} from '../../../types/lyrics';
import {
    buildNormalizedLyrics,
    buildSearchQueries,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    scoreTrackMatch,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../../utils/lyrics';
import { createLyricsClient } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import crypto from 'node:crypto';

/* ------------------------------- Constants -------------------------------- */

const SPOTIFY_WEB_UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const SECRETS_CACHE_TTL_MS = 60 * 60 * 1_000;
const TOKEN_REFRESH_BUFFER_MS = 60 * 1_000;

let cachedSecrets: { url: string; dict: Record<number, number[]>; expiresAt: number } | null = null;
let cachedWebToken: { cookie: string; token: string; expiresAt: number } | null = null;
let cachedCatalogToken: { creds: string; token: string; expiresAt: number } | null = null;

const client = createLyricsClient({
    browserHeaders: false,
    headers: { Accept: 'application/json', 'User-Agent': SPOTIFY_WEB_UA },
});

/* -------------------------------- Helpers --------------------------------- */

function normalizeCookie(raw: string): string {
    const trimmed = raw.trim();
    return trimmed.includes('sp_dc=') ? trimmed : `sp_dc=${trimmed}`;
}

function parseMsValue(raw: number | string | undefined): number | null {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
    if (typeof raw === 'string' && raw.trim()) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) return Math.round(parsed);
    }
    return null;
}

export function parseSpotifySecretsPayload(payload: unknown): Record<number, number[]> {
    const parsed: Record<number, number[]> = {};

    if (Array.isArray(payload)) {
        for (const item of payload) {
            if (!item || typeof item !== 'object') continue;
            const entry = item as { version?: unknown; secret?: unknown };
            const version = typeof entry.version === 'number' ? entry.version : Number(entry.version);
            if (!Number.isFinite(version)) continue;

            if (Array.isArray(entry.secret) && entry.secret.every((n) => typeof n === 'number')) {
                parsed[version] = entry.secret;
            } else if (typeof entry.secret === 'string' && entry.secret.length > 0) {
                parsed[version] = [...entry.secret].map((ch) => ch.charCodeAt(0));
            }
        }
        return parsed;
    }

    if (payload && typeof payload === 'object') {
        for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
            const version = Number.parseInt(k, 10);
            if (Number.isFinite(version) && Array.isArray(v) && v.every((n) => typeof n === 'number')) {
                parsed[version] = v;
            }
        }
    }

    return parsed;
}

function generateTotp(cipherBytes: number[], unixSeconds: number): string {
    const transformed = Buffer.from(cipherBytes.map((e, idx) => String(e ^ ((idx % 33) + 9))).join(''), 'utf8');
    const counter = BigInt(Math.floor(unixSeconds / 30));
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(counter, 0);

    const hmac = crypto.createHmac('sha1', transformed).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binaryCode = hmac.readUInt32BE(offset) & 0x7fffffff;
    return String(binaryCode % 1_000_000).padStart(6, '0');
}

async function resolveTotpParams(signal?: AbortSignal): Promise<Record<string, string> | null> {
    const secretsUrl = LYRICS_ROUTES.SPOTIFY.SECRETS_DICT;
    if (!secretsUrl) return null;

    try {
        let dict: Record<number, number[]>;
        if (cachedSecrets && cachedSecrets.url === secretsUrl && cachedSecrets.expiresAt > Date.now()) {
            dict = cachedSecrets.dict;
        } else {
            const secretsRes = await client.get<unknown>(secretsUrl, { signal });
            dict = parseSpotifySecretsPayload(secretsRes.data);
            if (Object.keys(dict).length === 0) return null;
            cachedSecrets = { url: secretsUrl, dict, expiresAt: Date.now() + SECRETS_CACHE_TTL_MS };
        }

        const maxVer = Object.keys(dict)
            .map((k) => Number.parseInt(k, 10))
            .filter((n) => Number.isFinite(n))
            .sort((a, b) => b - a)[0];
        if (!maxVer || !Array.isArray(dict[maxVer])) return null;

        let serverSec = Math.floor(Date.now() / 1_000);
        try {
            const stRes = await client.get<SpotifyServerTimeResponse>(LYRICS_ROUTES.SPOTIFY.SERVER_TIME, { signal });
            if (typeof stRes.data?.serverTime === 'number' && stRes.data.serverTime > 0) {
                serverSec = Math.floor(stRes.data.serverTime);
            }
        } catch {
            // Fall back to system clock when server-time fails.
        }

        const totp = generateTotp(dict[maxVer], serverSec);
        return { totp, totpServer: totp, totpVer: String(maxVer) };
    } catch {
        return null;
    }
}

async function fetchWebAccessToken(cookieHeader: string, signal?: AbortSignal): Promise<string | null> {
    if (
        cachedWebToken &&
        cachedWebToken.cookie === cookieHeader &&
        cachedWebToken.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS
    ) {
        return cachedWebToken.token;
    }

    const totpParams = await resolveTotpParams(signal);

    for (const reason of ['transport', 'init'] as const) {
        if (signal?.aborted) return null;
        try {
            const res = await client.get<SpotifyWebTokenResponse>(LYRICS_ROUTES.SPOTIFY.WEB_TOKEN, {
                params: {
                    reason,
                    productType: 'web-player',
                    ...(totpParams ?? {}),
                },
                headers: {
                    Cookie: cookieHeader,
                    'User-Agent': SPOTIFY_WEB_UA,
                    'app-platform': 'WebPlayer',
                    Referer: LYRICS_ROUTES.SPOTIFY.OPEN_HOME,
                },
                signal,
            });
            if (res.data?.accessToken) {
                const expiresAt =
                    typeof res.data.accessTokenExpirationTimestampMs === 'number'
                        ? res.data.accessTokenExpirationTimestampMs
                        : Date.now() + 15 * 60 * 1_000;
                cachedWebToken = { cookie: cookieHeader, token: res.data.accessToken, expiresAt };
                return res.data.accessToken;
            }
        } catch {
            // Retry with alternate `reason=init` parameter.
        }
    }

    return null;
}

async function fetchCatalogToken(webToken: string, signal?: AbortSignal): Promise<string> {
    if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) return webToken;

    const creds = `${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`;
    if (
        cachedCatalogToken &&
        cachedCatalogToken.creds === creds &&
        cachedCatalogToken.expiresAt > Date.now() + TOKEN_REFRESH_BUFFER_MS
    ) {
        return cachedCatalogToken.token;
    }

    try {
        const basic = Buffer.from(creds).toString('base64');
        const res = await client.post<SpotifyApiTokenResponse>(
            LYRICS_ROUTES.SPOTIFY.AUTH_TOKEN,
            'grant_type=client_credentials',
            {
                headers: {
                    Authorization: `Basic ${basic}`,
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                signal,
            }
        );
        if (res.data?.access_token) {
            const expiresInMs = typeof res.data.expires_in === 'number' ? res.data.expires_in * 1_000 : 3_600 * 1_000;
            cachedCatalogToken = { creds, token: res.data.access_token, expiresAt: Date.now() + expiresInMs };
            return res.data.access_token;
        }
        return webToken;
    } catch {
        return webToken;
    }
}

async function searchSpotifyTracks(
    term: string,
    bearerToken: string,
    signal?: AbortSignal
): Promise<SpotifyTrackItem[]> {
    try {
        const res = await client.get<SpotifySearchResponse>(LYRICS_ROUTES.SPOTIFY.API_SEARCH, {
            params: { q: term, type: 'track', limit: 10 },
            headers: {
                Authorization: `Bearer ${bearerToken}`,
                'User-Agent': SPOTIFY_WEB_UA,
            },
            signal,
        });
        return res.data?.tracks?.items ?? [];
    } catch {
        return [];
    }
}

function pickBestSpotifyTrack(tracks: SpotifyTrackItem[], query: LyricsQuery): SpotifyTrackItem | null {
    let best: SpotifyTrackItem | null = null;
    let bestScore = -Infinity;

    for (const track of tracks) {
        const artists = (track.artists ?? [])
            .map((a) => a.name)
            .filter(Boolean)
            .join(', ');
        const score = scoreTrackMatch({
            candidateTitle: track.name,
            candidateArtist: artists,
            candidateAlbum: track.album?.name,
            candidateDurationMs: track.duration_ms,
            candidateIsrc: track.external_ids?.isrc,
            queryTitle: query.title,
            queryArtist: query.artist,
            queryAlbum: query.album,
            queryDurationMs: query.durationMs,
            queryIsrc: query.isrc,
        });
        if (score > bestScore) {
            bestScore = score;
            best = track;
        }
    }

    return best;
}

function mapSpotifyLine(line: SpotifyLyricsLine, nextStartMs: number | null): LyricLine | null {
    const startMs = parseMsValue(line.startTimeMs);
    const lineEndMs = parseMsValue(line.endTimeMs) ?? nextStartMs;

    if (Array.isArray(line.syllables) && line.syllables.length > 0) {
        const pieces: TimedSyllablePiece[] = [];
        for (const syl of line.syllables) {
            if (!syl.text) continue;
            const sStart = parseMsValue(syl.startTimeMs);
            const sEnd = parseMsValue(syl.endTimeMs);
            if (sStart === null) continue;
            pieces.push({
                text: syl.text,
                startMs: sStart,
                endMs: sEnd ?? sStart + 500,
            });
        }
        const words = mergeSyllablePiecesToWords(pieces);
        if (words.length > 0) {
            return {
                text: words.map((w) => w.text).join(' '),
                start_ms: words[0].start_ms,
                end_ms: Math.max(words[words.length - 1].end_ms, lineEndMs ?? 0),
                words,
            };
        }
    }

    const text = (line.words ?? '').trim();
    if (!text || text === '♪') return null;

    return {
        text,
        ...(startMs !== null ? { start_ms: startMs } : {}),
        ...(lineEndMs !== null && startMs !== null && lineEndMs > startMs ? { end_ms: lineEndMs } : {}),
    };
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct Spotify Color Lyrics provider (`spclient.wg.spotify.com`) active only
 * when `SPOTIFY_COOKIE` (`sp_dc`) is configured via environment variables.
 */
export const spotifyProvider: LyricsProvider = {
    id: 'spotify',
    name: 'Spotify',
    tier: 'credential',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => Boolean(env.SPOTIFY_COOKIE),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        if (!env.SPOTIFY_COOKIE) return null;

        const cookieHeader = normalizeCookie(env.SPOTIFY_COOKIE);
        const webToken = await fetchWebAccessToken(cookieHeader, signal);
        if (!webToken || signal?.aborted) return null;

        const apiToken = await fetchCatalogToken(webToken, signal);
        let matched: SpotifyTrackItem | null = null;

        const queries = query.isrc
            ? [`isrc:${query.isrc}`, ...buildSearchQueries(query.title, query.artist, query.album).slice(0, 2)]
            : buildSearchQueries(query.title, query.artist, query.album).slice(0, 2);

        for (const term of queries) {
            if (signal?.aborted) break;
            const tracks = await searchSpotifyTracks(term, apiToken, signal);
            if (tracks.length > 0) {
                matched = pickBestSpotifyTrack(tracks, query);
                if (matched) break;
            }
        }

        if (!matched || signal?.aborted) return null;

        try {
            const res = await client.get<SpotifyColorLyricsResponse>(
                `${LYRICS_ROUTES.SPOTIFY.COLOR_LYRICS}/${encodeURIComponent(matched.id)}`,
                {
                    params: { format: 'json', vocalRemoval: false, market: 'from_token' },
                    headers: {
                        Authorization: `Bearer ${webToken}`,
                        Cookie: cookieHeader,
                        'User-Agent': SPOTIFY_WEB_UA,
                        'app-platform': 'WebPlayer',
                    },
                    signal,
                }
            );

            const rawLyrics = res.data?.lyrics;
            const rawLines = rawLyrics?.lines ?? [];
            if (rawLines.length === 0) return null;

            const isUnsynced = rawLyrics?.syncType?.toUpperCase() === 'UNSYNCED';
            const mappedLines: LyricLine[] = [];

            for (let i = 0; i < rawLines.length; i++) {
                const nextStart = i + 1 < rawLines.length ? parseMsValue(rawLines[i + 1].startTimeMs) : null;
                const mapped = mapSpotifyLine(rawLines[i], nextStart);
                if (!mapped) continue;
                if (isUnsynced) {
                    mappedLines.push({ text: mapped.text });
                } else {
                    mappedLines.push(mapped);
                }
            }

            if (mappedLines.length === 0) return null;

            const hasSyllables = mappedLines.some((l) => l.words?.some((w) => (w.syllables?.length ?? 0) > 1));
            const hasWords = mappedLines.some((l) => Boolean(l.words?.length));
            const syncLevel: LyricsSyncLevel = isUnsynced
                ? 'unsynced'
                : hasSyllables
                  ? 'syllable'
                  : hasWords
                    ? 'word'
                    : 'line';

            const finalLines = isUnsynced ? mappedLines : markInstrumentalGaps(splitBackgroundVocals(mappedLines));

            return buildNormalizedLyrics({
                provider: 'spotify',
                syncLevel,
                lines: finalLines,
                metadata: {
                    provider_id: matched.id,
                    title: matched.name,
                    artist:
                        (matched.artists ?? [])
                            .map((a) => a.name)
                            .filter(Boolean)
                            .join(', ') || query.artist,
                    album: matched.album?.name ?? query.album,
                    duration_ms: matched.duration_ms ?? query.durationMs,
                    ...(matched.external_ids?.isrc ? { isrc: matched.external_ids.isrc } : {}),
                    ...(rawLyrics?.language ? { language: rawLyrics.language } : {}),
                    ...(rawLyrics?.songWriters?.length ? { songwriters: rawLyrics.songWriters } : {}),
                },
            });
        } catch {
            return null;
        }
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        if (!env.SPOTIFY_COOKIE) return [];

        const webToken = await fetchWebAccessToken(normalizeCookie(env.SPOTIFY_COOKIE), signal);
        if (!webToken || signal?.aborted) return [];

        const apiToken = await fetchCatalogToken(webToken, signal);
        const tracks = await searchSpotifyTracks(
            query.artist ? `${query.q} ${query.artist}` : query.q,
            apiToken,
            signal
        );

        return tracks.map((track) => ({
            id: track.id,
            provider: 'spotify',
            title: track.name,
            artist:
                (track.artists ?? [])
                    .map((a) => a.name)
                    .filter(Boolean)
                    .join(', ') || 'Unknown Artist',
            ...(track.album?.name ? { album: track.album.name } : {}),
            ...(track.duration_ms ? { duration_ms: track.duration_ms } : {}),
            ...(track.external_ids?.isrc ? { isrc: track.external_ids.isrc } : {}),
            sync_levels: ['word', 'line', 'unsynced'],
        }));
    },
};
