import { env } from '../../../config/env';
import type {
    LyricLine,
    LyricWord,
    LyricsSearchCandidate,
    NormalizedLyricsDocument,
} from '../../../types/core/lyrics.model';
import type {
    DeezerAuthResponse,
    DeezerGraphQLLyricsResponse,
    DeezerSearchResponse,
    DeezerSearchTrack,
} from '../../../types/lyrics';
import {
    buildNormalizedLyrics,
    buildSearchQueries,
    markInstrumentalGaps,
    parsePlainLyrics,
    scoreTrackMatch,
    splitBackgroundVocals,
} from '../../../utils/lyrics';
import { createLyricsClient } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const DEEZER_JWT_TTL_MS = 4 * 60 * 1_000;
const DEEZER_JWT_BUFFER_MS = 30 * 1_000;

let cachedJwt: { cookie: string; jwt: string; expiresAt: number } | null = null;

const client = createLyricsClient({
    browserHeaders: false,
    headers: { Accept: 'application/json' },
});

const GET_LYRICS_QUERY = `query GetLyrics($trackId: String!) {
  track(trackId: $trackId) {
    id
    lyrics {
      id
      text
      synchronizedWordByWordLines {
        start
        end
        words { start end word }
      }
      synchronizedLines {
        line
        milliseconds
        duration
      }
      licence
      copyright
      writers
    }
  }
}`;

/* -------------------------------- Helpers --------------------------------- */

function normalizeDeezerCookie(): string | null {
    if (env.DEEZER_REFRESH_TOKEN) {
        const raw = env.DEEZER_REFRESH_TOKEN.trim();
        return raw.startsWith('refresh-token=') ? raw : `refresh-token=${raw}`;
    }

    if (env.DEEZER_ARL) {
        const raw = env.DEEZER_ARL.trim();
        return raw.startsWith('arl=') ? raw : `arl=${raw}`;
    }

    return null;
}

function getJwtExpiryMs(jwt: string): number {
    try {
        const [, payloadSeg] = jwt.split('.');
        if (!payloadSeg) return Date.now() + DEEZER_JWT_TTL_MS;
        const payload = JSON.parse(Buffer.from(payloadSeg, 'base64url').toString('utf8')) as { exp?: unknown };
        if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
            return payload.exp * 1_000;
        }
    } catch {
        // Fallback to static TTL when JWT payload cannot be decoded.
    }
    return Date.now() + DEEZER_JWT_TTL_MS;
}

async function authenticateDeezer(signal?: AbortSignal): Promise<string | null> {
    const cookie = normalizeDeezerCookie();
    if (!cookie) return null;

    if (cachedJwt && cachedJwt.cookie === cookie && cachedJwt.expiresAt > Date.now() + DEEZER_JWT_BUFFER_MS) {
        return cachedJwt.jwt;
    }

    try {
        const res = await client.post<DeezerAuthResponse>(LYRICS_ROUTES.DEEZER.AUTH_RENEW, '{}', {
            headers: {
                Cookie: cookie,
                'Content-Type': 'application/json',
                Referer: LYRICS_ROUTES.DEEZER.WEB_REFERER,
                Origin: LYRICS_ROUTES.DEEZER.WEB_ORIGIN,
            },
            signal,
        });
        const jwt = res.data?.jwt;
        if (!jwt) return null;

        cachedJwt = { cookie, jwt, expiresAt: getJwtExpiryMs(jwt) };
        return jwt;
    } catch {
        return null;
    }
}

async function searchDeezerTracks(term: string, signal?: AbortSignal): Promise<DeezerSearchTrack[]> {
    try {
        const res = await client.get<DeezerSearchResponse>(LYRICS_ROUTES.DEEZER.SEARCH, {
            params: { q: term, limit: 10 },
            signal,
        });
        return Array.isArray(res.data?.data) ? res.data.data : [];
    } catch {
        return [];
    }
}

function pickBestDeezerTrack(tracks: DeezerSearchTrack[], query: LyricsQuery): DeezerSearchTrack | null {
    let best: DeezerSearchTrack | null = null;
    let bestScore = -Infinity;

    for (const track of tracks) {
        const durationMs = track.duration && track.duration > 0 ? track.duration * 1_000 : undefined;
        const score = scoreTrackMatch({
            candidateTitle: track.title,
            candidateArtist: track.artist?.name,
            candidateAlbum: track.album?.title,
            candidateDurationMs: durationMs,
            candidateIsrc: track.isrc,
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

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct Deezer GraphQL lyrics provider (`pipe.deezer.com/api`) active only
 * when `DEEZER_ARL` or `DEEZER_REFRESH_TOKEN` is configured via env.
 */
export const deezerProvider: LyricsProvider = {
    id: 'deezer',
    name: 'Deezer',
    tier: 'credential',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => Boolean(env.DEEZER_ARL || env.DEEZER_REFRESH_TOKEN),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const jwt = await authenticateDeezer(signal);
        if (!jwt || signal?.aborted) return null;

        let matched: DeezerSearchTrack | null = null;
        for (const term of buildSearchQueries(query.title, query.artist, query.album).slice(0, 2)) {
            if (signal?.aborted) break;
            const tracks = await searchDeezerTracks(term, signal);
            if (tracks.length > 0) {
                matched = pickBestDeezerTrack(tracks, query);
                if (matched) break;
            }
        }

        if (!matched || signal?.aborted) return null;

        try {
            const res = await client.post<DeezerGraphQLLyricsResponse>(
                LYRICS_ROUTES.DEEZER.GRAPHQL,
                {
                    operationName: 'GetLyrics',
                    variables: { trackId: String(matched.id) },
                    query: GET_LYRICS_QUERY,
                },
                {
                    headers: {
                        Authorization: `Bearer ${jwt}`,
                        'Content-Type': 'application/json',
                    },
                    signal,
                }
            );

            const lyricsData = res.data?.data?.track?.lyrics;
            if (!lyricsData) return null;

            const songwriters = lyricsData.writers
                ? lyricsData.writers
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                : [];
            const meta = {
                provider_id: String(matched.id),
                title: matched.title,
                artist: matched.artist?.name ?? query.artist,
                album: matched.album?.title ?? query.album,
                duration_ms: matched.duration && matched.duration > 0 ? matched.duration * 1_000 : query.durationMs,
                ...(matched.isrc ? { isrc: matched.isrc } : {}),
                ...(songwriters.length > 0 ? { songwriters } : {}),
                ...(lyricsData.copyright ? { copyright: lyricsData.copyright } : {}),
                ...(lyricsData.licence ? { licence: lyricsData.licence } : {}),
            };

            if (lyricsData.synchronizedWordByWordLines && lyricsData.synchronizedWordByWordLines.length > 0) {
                const lines: LyricLine[] = [];
                for (const line of lyricsData.synchronizedWordByWordLines) {
                    const words: LyricWord[] = (line.words ?? [])
                        .filter((w) => Boolean(w.word?.trim()))
                        .map((w) => ({
                            text: w.word.trim(),
                            start_ms: Math.max(0, w.start),
                            end_ms: Math.max(w.start, w.end),
                        }));
                    if (words.length === 0) continue;

                    lines.push({
                        text: words.map((w) => w.text).join(' '),
                        start_ms: words[0].start_ms,
                        end_ms: Math.max(line.end, words[words.length - 1].end_ms),
                        words,
                    });
                }
                if (lines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'deezer',
                        syncLevel: 'word',
                        lines: markInstrumentalGaps(splitBackgroundVocals(lines)),
                        plainText: lyricsData.text,
                        metadata: meta,
                    });
                }
            }

            if (lyricsData.synchronizedLines && lyricsData.synchronizedLines.length > 0) {
                const lines: LyricLine[] = [];
                for (const row of lyricsData.synchronizedLines) {
                    const startMs = Number(row.milliseconds);
                    const durMs = Number(row.duration ?? 0);
                    const text = row.line?.trim();
                    if (!text || !Number.isFinite(startMs)) continue;

                    lines.push({
                        text,
                        start_ms: Math.round(startMs),
                        ...(Number.isFinite(durMs) && durMs > 0 ? { end_ms: Math.round(startMs + durMs) } : {}),
                    });
                }
                if (lines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'deezer',
                        syncLevel: 'line',
                        lines: markInstrumentalGaps(splitBackgroundVocals(lines)),
                        plainText: lyricsData.text,
                        metadata: meta,
                    });
                }
            }

            if (lyricsData.text?.trim()) {
                const lines = parsePlainLyrics(lyricsData.text);
                if (lines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'deezer',
                        syncLevel: 'unsynced',
                        lines,
                        plainText: lyricsData.text,
                        metadata: meta,
                    });
                }
            }

            return null;
        } catch {
            return null;
        }
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        if (!this.isConfigured()) return [];

        const tracks = await searchDeezerTracks(query.artist ? `${query.q} ${query.artist}` : query.q, signal);
        return tracks.map((track) => ({
            id: String(track.id),
            provider: 'deezer',
            title: track.title,
            artist: track.artist?.name || 'Unknown Artist',
            ...(track.album?.title ? { album: track.album.title } : {}),
            ...(track.duration && track.duration > 0 ? { duration_ms: track.duration * 1_000 } : {}),
            ...(track.isrc ? { isrc: track.isrc } : {}),
            sync_levels: ['word', 'line', 'unsynced'],
        }));
    },
};
