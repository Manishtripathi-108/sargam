import { env } from '../../../config/env';
import type { LyricsSearchCandidate, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type {
    AppleMusicAccountResponse,
    AppleMusicLyricsResponse,
    AppleMusicSearchResponse,
    AppleMusicSong,
} from '../../../types/lyrics';
import { buildSearchQueries, normalizeTtmlResponse, scoreTrackMatch } from '../../../utils/lyrics';
import { createLyricsClient, firstPreferred, type LyricsAttempt } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import { isAxiosError } from 'axios';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_ANDROID_UA = 'Music/6.1 Android/16 model/RealmeGT2Pro build/1472 (dt:66)';
const SCRIPT_TAG_REGEX = /src="(\/assets\/index[^"]+\.js)"|(\/assets\/index[~-][a-zA-Z0-9]+\.js)/;
const GENERIC_JWT_REGEX = /(eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g;
const DEV_TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;
const MUT_QUARANTINE_MS = 5 * 60 * 1000;
const KEYLESS_ISRC_MIN_SCORE = 80;
const KEYLESS_ISRC_MAX_DURATION_DELTA_MS = 12_000;

let cachedWebDevToken: { token: string; expiresAt: number } | null = null;
let mutCursor = 0;
const mutQuarantineUntil = new Map<string, number>();
const mutStorefrontCache = new Map<string, string>();

const webClient = createLyricsClient();
// Android subscriber requests identify the native Music app, which does not send browser client hints.
const androidClient = createLyricsClient({ browserHeaders: false });

/* -------------------------------- Token Utils ----------------------------- */

function decodeJwtPart(segment: string): Record<string, unknown> | null {
    try {
        const parsed: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}

export function extractWebPlayKidJwt(jsBundle: string): string | null {
    const candidates = jsBundle.match(GENERIC_JWT_REGEX) ?? [];
    for (const token of candidates) {
        const [headerSeg] = token.split('.');
        const header = headerSeg ? decodeJwtPart(headerSeg) : null;
        if (header?.kid === 'WebPlayKid') {
            return token;
        }
    }

    return candidates[0] ?? null;
}

function getJwtExpiryMs(token: string): number {
    const [, payloadSeg] = token.split('.');
    const payload = payloadSeg ? decodeJwtPart(payloadSeg) : null;
    const exp = payload?.exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1_000 : Date.now() + 60 * 60 * 1_000;
}

function parseMutTokens(raw?: string): string[] {
    if (!raw) return [];
    const seen = new Set<string>();
    for (const part of raw.split(',')) {
        const cleaned = part.trim().replace(/^media-user-token=/i, '');
        if (cleaned) seen.add(cleaned);
    }
    return [...seen];
}

function getNextHealthyMuts(): string[] {
    const tokens = parseMutTokens(env.APPLE_MUSIC_AUTH_TOKEN);
    if (tokens.length <= 1) return tokens;

    const now = Date.now();
    const start = mutCursor++ % tokens.length;
    const rotated = [...tokens.slice(start), ...tokens.slice(0, start)];
    const healthy = rotated.filter((token) => (mutQuarantineUntil.get(token) ?? 0) <= now);
    if (healthy.length > 0) return healthy;

    // All MUTs are temporarily rate-limited; try the one whose quarantine expires soonest.
    return [...tokens].sort((a, b) => (mutQuarantineUntil.get(a) ?? 0) - (mutQuarantineUntil.get(b) ?? 0));
}

function quarantineMut(token: string): void {
    mutQuarantineUntil.set(token, Date.now() + MUT_QUARANTINE_MS);
}

/** Resolves the public WebPlayKid developer JWT (from env override or music.apple.com JS bundle). */
export async function resolveAppleWebDevToken(signal?: AbortSignal): Promise<string | null> {
    if (env.APPLE_MUSIC_DEV_TOKEN) return env.APPLE_MUSIC_DEV_TOKEN;

    if (cachedWebDevToken && cachedWebDevToken.expiresAt > Date.now() + DEV_TOKEN_REFRESH_BUFFER_MS) {
        return cachedWebDevToken.token;
    }

    const storefront = env.APPLE_MUSIC_STOREFRONT ?? 'us';
    const pageUrls = [
        LYRICS_ROUTES.APPLE_MUSIC.WEB_BROWSE.replace('{storefront}', storefront),
        LYRICS_ROUTES.APPLE_MUSIC.WEB_HOME,
    ];

    for (const pageUrl of pageUrls) {
        if (signal?.aborted) break;
        try {
            const pageRes = await webClient.get<string>(pageUrl, { responseType: 'text', signal });
            const match = typeof pageRes.data === 'string' ? pageRes.data.match(SCRIPT_TAG_REGEX) : null;
            const scriptPath = match?.[1] ?? match?.[2];
            if (!scriptPath) continue;

            const normalizedPath = scriptPath.startsWith('/') ? scriptPath : `/${scriptPath}`;
            const jsRes = await webClient.get<string>(`${LYRICS_ROUTES.APPLE_MUSIC.WEB_ORIGIN}${normalizedPath}`, {
                responseType: 'text',
                signal,
            });
            if (typeof jsRes.data !== 'string') continue;

            const token = extractWebPlayKidJwt(jsRes.data);
            if (!token) continue;

            cachedWebDevToken = { token, expiresAt: getJwtExpiryMs(token) };
            return token;
        } catch {
            continue;
        }
    }

    return null;
}

/* ------------------------------- Sessions --------------------------------- */

interface AppleSession {
    client: typeof webClient;
    headers: Record<string, string>;
    storefront: string;
    mutToken?: string;
}

function buildWebHeaders(devToken: string, mutToken?: string): Record<string, string> {
    return {
        Authorization: `Bearer ${devToken}`,
        Accept: 'application/json',
        Origin: LYRICS_ROUTES.APPLE_MUSIC.WEB_ORIGIN,
        Referer: LYRICS_ROUTES.APPLE_MUSIC.WEB_HOME,
        ...(mutToken ? { 'music-user-token': mutToken, 'media-user-token': mutToken } : {}),
    };
}

async function resolveAccountStorefront(devToken: string, mutToken?: string, signal?: AbortSignal): Promise<string> {
    if (env.APPLE_MUSIC_STOREFRONT) return env.APPLE_MUSIC_STOREFRONT;
    if (!mutToken) return 'us';

    const cached = mutStorefrontCache.get(mutToken);
    if (cached) return cached;

    try {
        const res = await webClient.get<AppleMusicAccountResponse>(
            `${LYRICS_ROUTES.APPLE_MUSIC.BASE}${LYRICS_ROUTES.APPLE_MUSIC.ME_ACCOUNT}`,
            {
                params: { meta: 'subscription' },
                headers: buildWebHeaders(devToken, mutToken),
                signal,
            }
        );
        const storefront = res.data?.meta?.subscription?.storefront?.trim().toLowerCase();
        if (storefront && /^[a-z]{2}$/.test(storefront)) {
            mutStorefrontCache.set(mutToken, storefront);
            return storefront;
        }
    } catch {
        // Storefront lookup is best-effort; default cleanly to US.
    }

    return 'us';
}

async function getAppleSessions(signal?: AbortSignal): Promise<AppleSession[]> {
    if (env.APPLE_MUSIC_ANDROID_AUTH_TOKEN) {
        return [
            {
                client: androidClient,
                storefront: env.APPLE_MUSIC_STOREFRONT ?? 'us',
                headers: {
                    Authorization: `Bearer ${env.APPLE_MUSIC_ANDROID_AUTH_TOKEN}`,
                    'User-Agent': DEFAULT_ANDROID_UA,
                    ...(env.APPLE_MUSIC_ANDROID_DSID ? { 'x-dsid': env.APPLE_MUSIC_ANDROID_DSID } : {}),
                },
            },
        ];
    }

    const mutTokens = getNextHealthyMuts();
    if (mutTokens.length === 0) return [];

    const devToken = await resolveAppleWebDevToken(signal);
    if (!devToken) return [];

    const primaryStorefront = await resolveAccountStorefront(devToken, mutTokens[0], signal);
    return mutTokens.map((mutToken) => ({
        client: webClient,
        mutToken,
        storefront: mutStorefrontCache.get(mutToken) ?? primaryStorefront,
        headers: buildWebHeaders(devToken, mutToken),
    }));
}

async function runWithSessionFailover<T>(
    sessions: AppleSession[],
    run: (session: AppleSession) => Promise<T>,
    signal?: AbortSignal
): Promise<{ result: T; session: AppleSession } | null> {
    for (const session of sessions) {
        if (signal?.aborted) break;
        try {
            const result = await run(session);
            return { result, session };
        } catch (error) {
            if (signal?.aborted) throw error;
            const status = isAxiosError(error) ? error.response?.status : undefined;
            if (status === 429 && session.mutToken) {
                quarantineMut(session.mutToken);
                continue;
            }
            if (status === 401 && session.mutToken) {
                if (!env.APPLE_MUSIC_DEV_TOKEN) cachedWebDevToken = null;
                continue;
            }
            throw error;
        }
    }
    return null;
}

/* ----------------------------- Catalog Helpers ---------------------------- */

function pickBestAppleSong(
    songs: AppleMusicSong[],
    query: LyricsQuery
): { song: AppleMusicSong; score: number } | null {
    const withLyrics = songs.filter((s) => s.attributes?.hasLyrics !== false);
    const pool = withLyrics.length > 0 ? withLyrics : songs;

    let best: { song: AppleMusicSong; matchScore: number; rankedScore: number } | null = null;

    for (const song of pool) {
        const attrs = song.attributes;
        if (!attrs?.name) continue;
        const matchScore = scoreTrackMatch({
            candidateTitle: attrs.name,
            candidateArtist: attrs.artistName,
            candidateAlbum: attrs.albumName,
            candidateDurationMs: attrs.durationInMillis,
            candidateIsrc: attrs.isrc,
            queryTitle: query.title,
            queryArtist: query.artist,
            queryAlbum: query.album,
            queryDurationMs: query.durationMs,
            queryIsrc: query.isrc,
        });
        const syncBonus = attrs.hasTimeSyncedLyrics === true ? 10 : attrs.hasTimeSyncedLyrics === false ? -20 : 0;
        const rankedScore = matchScore + syncBonus;

        if (!best || rankedScore > best.rankedScore) {
            best = { song, matchScore, rankedScore };
        }
    }

    return best ? { song: best.song, score: best.matchScore } : null;
}

async function searchCatalogSongs(
    query: LyricsQuery,
    session: Pick<AppleSession, 'client' | 'headers' | 'storefront'>,
    signal?: AbortSignal
): Promise<{ song: AppleMusicSong; score: number } | null> {
    const { client, headers, storefront } = session;
    const catalog = LYRICS_ROUTES.APPLE_MUSIC.BASE;
    const attempts: LyricsAttempt<{ song: AppleMusicSong; score: number }>[] = [];

    if (query.isrc) {
        attempts.push(async (requestSignal) => {
            const path = LYRICS_ROUTES.APPLE_MUSIC.CATALOG_SONGS.replace('{storefront}', storefront);
            const res = await client.get<AppleMusicSearchResponse>(catalog + path, {
                params: { 'filter[isrc]': query.isrc },
                headers,
                signal: requestSignal,
            });
            return pickBestAppleSong(res.data?.data ?? [], query);
        });
    }

    const searchPath = LYRICS_ROUTES.APPLE_MUSIC.CATALOG_SEARCH.replace('{storefront}', storefront);
    for (const term of buildSearchQueries(query.title, query.artist, query.album).slice(0, 2)) {
        attempts.push(async (requestSignal) => {
            const res = await client.get<AppleMusicSearchResponse>(catalog + searchPath, {
                params: { types: 'songs', limit: 25, term },
                headers,
                signal: requestSignal,
            });
            return pickBestAppleSong(res.data?.results?.songs?.data ?? [], query);
        });
    }

    return firstPreferred(attempts, signal);
}

/**
 * Resolves a matching Apple Music catalog song (including its `isrc`) using only the scraped
 * public WebPlayKid developer JWT so callers such as `lrc.red` need no user `media-user-token`.
 */
export async function findAppleCatalogSongKeyless(
    query: LyricsQuery,
    signal?: AbortSignal
): Promise<AppleMusicSong | null> {
    const devToken = await resolveAppleWebDevToken(signal);
    if (!devToken || signal?.aborted) return null;

    const hit = await searchCatalogSongs(
        query,
        {
            client: webClient,
            storefront: env.APPLE_MUSIC_STOREFRONT ?? 'us',
            headers: buildWebHeaders(devToken),
        },
        signal
    );
    if (!hit || hit.score < KEYLESS_ISRC_MIN_SCORE) return null;

    const candDuration = hit.song.attributes?.durationInMillis;
    if (
        candDuration !== undefined &&
        query.durationMs !== undefined &&
        Math.abs(candDuration - query.durationMs) > KEYLESS_ISRC_MAX_DURATION_DELTA_MS
    ) {
        return null;
    }

    return hit.song;
}

/* ----------------------------- TTML Fetching ------------------------------ */

async function fetchAppleTTML(
    song: AppleMusicSong,
    { client, headers, storefront }: AppleSession,
    format: LyricsQuery['format'],
    signal?: AbortSignal
): Promise<string | null> {
    const hasTimeSynced = song.attributes?.hasTimeSyncedLyrics;
    // Skip timed-only formats immediately when Apple explicitly reports no synced lyrics exist.
    if (hasTimeSynced === false && (format === 'lrc' || format === 'elrc')) {
        return null;
    }

    const encodedId = encodeURIComponent(song.id);
    const paths =
        hasTimeSynced === false
            ? [LYRICS_ROUTES.APPLE_MUSIC.LYRICS.replace('{storefront}', storefront).replace('{id}', encodedId)]
            : [
                  LYRICS_ROUTES.APPLE_MUSIC.SYLLABLE_LYRICS.replace('{storefront}', storefront).replace(
                      '{id}',
                      encodedId
                  ),
                  LYRICS_ROUTES.APPLE_MUSIC.LYRICS.replace('{storefront}', storefront).replace('{id}', encodedId),
              ];

    return firstPreferred(
        paths.map((path) => async (requestSignal: AbortSignal) => {
            const res = await client.get<AppleMusicLyricsResponse>(`${LYRICS_ROUTES.APPLE_MUSIC.BASE}${path}`, {
                params: { 'l[lyrics]': 'en-US', extend: 'ttmlLocalizations', 'l[script]': 'en-Latn' },
                headers,
                signal: requestSignal,
            });
            const attrs = res.data?.data?.[0]?.attributes;
            const ttml = attrs?.ttml || attrs?.ttmlLocalizations;
            return ttml?.includes('<tt') ? ttml : null;
        }),
        signal
    );
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct Apple Music provider (`amp-api.music.apple.com`) active only when a subscriber
 * `APPLE_MUSIC_AUTH_TOKEN` (single or comma-separated multi-MUT) or `APPLE_MUSIC_ANDROID_AUTH_TOKEN` is set.
 */
export const appleMusicProvider: LyricsProvider = {
    id: 'applemusic',
    name: 'Apple Music',
    tier: 'credential',
    supportedFormats: ['plain', 'lrc', 'elrc', 'ttml', 'structured'],

    isConfigured: () =>
        Boolean(parseMutTokens(env.APPLE_MUSIC_AUTH_TOKEN).length > 0 || env.APPLE_MUSIC_ANDROID_AUTH_TOKEN),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const sessions = await getAppleSessions(signal);
        if (sessions.length === 0 || signal?.aborted) return null;

        const searchRun = await runWithSessionFailover(
            sessions,
            (session) => searchCatalogSongs(query, session, signal),
            signal
        );
        const matched = searchRun?.result?.song;
        if (!matched || !searchRun || signal?.aborted) return null;

        // Re-order failover so the session that matched the search (or same storefront) runs first for lyrics.
        const lyricsSessions = [searchRun.session, ...sessions.filter((s) => s !== searchRun.session)];
        const ttmlRun = await runWithSessionFailover(
            lyricsSessions,
            (session) => fetchAppleTTML(matched, session, query.format, signal),
            signal
        );
        const ttml = ttmlRun?.result;
        if (!ttml) return null;

        const attrs = matched.attributes;
        const songwriters =
            attrs?.songwriterNames && attrs.songwriterNames.length > 0
                ? attrs.songwriterNames
                : attrs?.composerName
                  ? [attrs.composerName]
                  : [];

        return normalizeTtmlResponse({
            provider: 'applemusic',
            ttml,
            metadata: {
                provider_id: matched.id,
                title: attrs?.name ?? query.title,
                artist: attrs?.artistName ?? query.artist,
                album: attrs?.albumName ?? query.album,
                duration_ms: attrs?.durationInMillis ?? query.durationMs,
                ...(attrs?.isrc ? { isrc: attrs.isrc } : {}),
                ...(songwriters.length > 0 ? { songwriters } : {}),
            },
        });
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        const sessions = await getAppleSessions(signal);
        if (sessions.length === 0 || signal?.aborted) return [];

        const term = query.artist ? `${query.q} ${query.artist}` : query.q;
        const searchRun = await runWithSessionFailover(
            sessions,
            async ({ client, headers, storefront }) => {
                const searchUrl = `${LYRICS_ROUTES.APPLE_MUSIC.BASE}${LYRICS_ROUTES.APPLE_MUSIC.CATALOG_SEARCH.replace('{storefront}', storefront)}`;
                const res = await client.get<AppleMusicSearchResponse>(searchUrl, {
                    params: { types: 'songs', limit: 10, term },
                    headers,
                    signal,
                });
                return res.data?.results?.songs?.data ?? [];
            },
            signal
        ).catch(() => null);

        const songs = searchRun?.result ?? [];
        return songs
            .filter((song) => Boolean(song.attributes?.name))
            .map((song) => ({
                id: song.id,
                provider: 'applemusic',
                title: song.attributes!.name!,
                artist: song.attributes!.artistName || 'Unknown Artist',
                ...(song.attributes?.albumName ? { album: song.attributes.albumName } : {}),
                ...(song.attributes?.durationInMillis ? { duration_ms: song.attributes.durationInMillis } : {}),
                ...(song.attributes?.isrc ? { isrc: song.attributes.isrc } : {}),
                sync_levels: ['syllable', 'word', 'line'],
            }));
    },
};
