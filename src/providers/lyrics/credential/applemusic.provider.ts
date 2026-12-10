import { env } from '../../../config/env';
import type { LyricsSearchCandidate, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { AppleMusicLyricsResponse, AppleMusicSearchResponse, AppleMusicSong } from '../../../types/lyrics';
import { buildSearchQueries, normalizeTtmlResponse, scoreTrackMatch } from '../../../utils/lyrics';
import { createLyricsClient, firstPreferred, type LyricsAttempt } from '../lyrics.http';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import APPLE_MUSIC_ROUTES from './applemusic.routes';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_ANDROID_UA = 'Music/6.1 Android/16 model/RealmeGT2Pro build/1472 (dt:66)';
const SCRIPT_TAG_REGEX = /src="(\/assets\/index[^"]+\.js)"|(\/assets\/index-[a-zA-Z0-9]+\.js)/;
const JWT_REGEX = /(eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6IldlYlBsYXlLaWQifQ\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/;
const GENERIC_JWT_REGEX = /(eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/;

const webClient = createLyricsClient();
// Android subscriber requests identify the native Music app, which does not send browser client hints.
const androidClient = createLyricsClient({ browserHeaders: false });

/* -------------------------------- Helpers --------------------------------- */

function getStorefront(): string {
    return env.APPLE_MUSIC_STOREFRONT ?? 'us';
}

async function resolveWebDevToken(signal?: AbortSignal): Promise<string | null> {
    if (env.APPLE_MUSIC_DEV_TOKEN) return env.APPLE_MUSIC_DEV_TOKEN;

    try {
        const homeRes = await webClient.get<string>(APPLE_MUSIC_ROUTES.WEB_HOME, {
            responseType: 'text',
            signal,
        });
        const match = typeof homeRes.data === 'string' ? homeRes.data.match(SCRIPT_TAG_REGEX) : null;
        const scriptPath = match?.[1] ?? match?.[2];
        if (!scriptPath) return null;

        const jsRes = await webClient.get<string>(`https://music.apple.com${scriptPath}`, {
            responseType: 'text',
            signal,
        });
        if (typeof jsRes.data !== 'string') return null;

        const tokenMatch = jsRes.data.match(JWT_REGEX) ?? jsRes.data.match(GENERIC_JWT_REGEX);
        return tokenMatch?.[1] ?? null;
    } catch {
        return null;
    }
}

interface AppleSession {
    client: typeof webClient;
    headers: Record<string, string>;
}

async function getAppleSession(signal?: AbortSignal): Promise<AppleSession | null> {
    if (env.APPLE_MUSIC_ANDROID_AUTH_TOKEN) {
        return {
            client: androidClient,
            headers: {
                Authorization: `Bearer ${env.APPLE_MUSIC_ANDROID_AUTH_TOKEN}`,
                'User-Agent': DEFAULT_ANDROID_UA,
                ...(env.APPLE_MUSIC_ANDROID_DSID ? { 'x-dsid': env.APPLE_MUSIC_ANDROID_DSID } : {}),
            },
        };
    }

    if (!env.APPLE_MUSIC_AUTH_TOKEN) return null;

    const devToken = await resolveWebDevToken(signal);
    if (!devToken) return null;

    return {
        client: webClient,
        headers: {
            Authorization: `Bearer ${devToken}`,
            'music-user-token': env.APPLE_MUSIC_AUTH_TOKEN,
            'media-user-token': env.APPLE_MUSIC_AUTH_TOKEN,
            Origin: 'https://music.apple.com',
            Referer: 'https://music.apple.com/',
        },
    };
}

function pickBestAppleSong(songs: AppleMusicSong[], query: LyricsQuery): AppleMusicSong | null {
    const withLyrics = songs.filter((s) => s.attributes?.hasLyrics !== false);
    const pool = withLyrics.length > 0 ? withLyrics : songs;

    let best: AppleMusicSong | null = null;
    let bestScore = -Infinity;

    for (const song of pool) {
        const attrs = song.attributes;
        if (!attrs?.name) continue;
        const score = scoreTrackMatch({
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

        if (score > bestScore) {
            bestScore = score;
            best = song;
        }
    }

    return best;
}

async function fetchAppleTTML(
    songId: string,
    storefront: string,
    { client, headers }: AppleSession,
    signal?: AbortSignal
): Promise<string | null> {
    const paths = [
        APPLE_MUSIC_ROUTES.SYLLABLE_LYRICS.replace('{storefront}', storefront).replace(
            '{id}',
            encodeURIComponent(songId)
        ),
        APPLE_MUSIC_ROUTES.LYRICS.replace('{storefront}', storefront).replace('{id}', encodeURIComponent(songId)),
    ];

    return firstPreferred(
        paths.map((path) => async (requestSignal: AbortSignal) => {
            const res = await client.get<AppleMusicLyricsResponse>(`${APPLE_MUSIC_ROUTES.BASE}${path}`, {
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
 * `APPLE_MUSIC_AUTH_TOKEN` or `APPLE_MUSIC_ANDROID_AUTH_TOKEN` is configured via env.
 */
export const appleMusicProvider: LyricsProvider = {
    id: 'applemusic',
    name: 'Apple Music',
    tier: 'credential',
    supportedFormats: ['plain', 'lrc', 'elrc', 'ttml', 'structured'],

    isConfigured: () => Boolean(env.APPLE_MUSIC_AUTH_TOKEN || env.APPLE_MUSIC_ANDROID_AUTH_TOKEN),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const session = await getAppleSession(signal);
        if (!session || signal?.aborted) return null;

        const { client, headers } = session;
        const storefront = getStorefront();
        const catalog = APPLE_MUSIC_ROUTES.BASE;
        const attempts: LyricsAttempt<AppleMusicSong>[] = [];
        if (query.isrc) {
            attempts.push(async (requestSignal) => {
                const path = APPLE_MUSIC_ROUTES.CATALOG_SONGS.replace('{storefront}', storefront);
                const res = await client.get<AppleMusicSearchResponse>(catalog + path, {
                    params: { 'filter[isrc]': query.isrc },
                    headers,
                    signal: requestSignal,
                });
                return pickBestAppleSong(res.data?.data ?? [], query);
            });
        }
        const path = APPLE_MUSIC_ROUTES.CATALOG_SEARCH.replace('{storefront}', storefront);
        for (const term of buildSearchQueries(query.title, query.artist, query.album).slice(0, 2)) {
            attempts.push(async (requestSignal) => {
                const res = await client.get<AppleMusicSearchResponse>(catalog + path, {
                    params: { types: 'songs', limit: 25, term },
                    headers,
                    signal: requestSignal,
                });
                return pickBestAppleSong(res.data?.results?.songs?.data ?? [], query);
            });
        }
        const matched = await firstPreferred(attempts, signal);
        if (!matched || signal?.aborted) return null;

        const ttml = await fetchAppleTTML(matched.id, storefront, session, signal);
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
        const session = await getAppleSession(signal);
        if (!session || signal?.aborted) return [];

        const { client, headers } = session;
        const storefront = getStorefront();
        const searchUrl = `${APPLE_MUSIC_ROUTES.BASE}${APPLE_MUSIC_ROUTES.CATALOG_SEARCH.replace('{storefront}', storefront)}`;
        const term = query.artist ? `${query.q} ${query.artist}` : query.q;

        try {
            const res = await client.get<AppleMusicSearchResponse>(searchUrl, {
                params: { types: 'songs', limit: 10, term },
                headers,
                signal,
            });
            const songs = res.data?.results?.songs?.data ?? [];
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
        } catch {
            return [];
        }
    },
};
