import { env } from '../../../config/env';
import type { LyricsSearchCandidate } from '../../../types/core/lyrics.model';
import type {
    KugouDownloadResponse,
    KugouSearchCandidate,
    KugouSearchResponse,
    KugouSongInfo,
    KugouSongSearchResponse,
} from '../../../types/lyrics';
import { durationFromSeconds, scoreTrackMatch, simplifyTrackName } from '../../../utils/lyrics';
import { createLyricsClient, firstPreferred, type LyricsAttempt } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';
import { decryptKrc, parseKrcDocument } from './kugou.parser';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 12_000;
const KUGOU_HOSTS = [LYRICS_ROUTES.KUGOU.BASE, LYRICS_ROUTES.KUGOU.MIRROR_BASE] as const;

const client = createLyricsClient();

/* ----------------------------- Keyword Search ----------------------------- */

function pickBestSongInfo(songs: KugouSongInfo[], title: string, artist: string, durationMs?: number) {
    let best: { hash: string; durationMs?: number } | undefined;
    let bestScore = -Infinity;

    for (const song of songs) {
        if (!song.hash || !song.songname) continue;
        const songDurationMs = durationFromSeconds(song.duration);
        if (
            songDurationMs !== undefined &&
            durationMs !== undefined &&
            Math.abs(songDurationMs - durationMs) > MAX_DURATION_DELTA_MS
        ) {
            continue;
        }

        const score = scoreTrackMatch({
            candidateTitle: song.songname,
            candidateArtist: song.singername,
            candidateAlbum: song.album_name,
            candidateDurationMs: songDurationMs,
            queryTitle: title,
            queryArtist: artist,
            queryDurationMs: durationMs,
        });
        if (score > bestScore) {
            bestScore = score;
            best = { hash: song.hash, durationMs: songDurationMs };
        }
    }

    return best;
}

async function fetchCandidateList(
    baseUrl: string,
    params: Record<string, string | number | undefined>,
    signal: AbortSignal
): Promise<KugouSearchCandidate[] | null> {
    const { data } = await client.get<KugouSearchResponse>(`${baseUrl}${LYRICS_ROUTES.KUGOU.SEARCH}`, {
        params,
        signal,
    });
    return Array.isArray(data?.candidates) ? data.candidates : null;
}

async function resolveSongHashSearch<T>(
    keyword: string,
    query: Pick<LyricsQuery, 'title' | 'artist' | 'durationMs'>,
    signal: AbortSignal,
    select: (candidates: KugouSearchCandidate[]) => T | undefined
): Promise<T | null> {
    const songRes = await client.get<KugouSongSearchResponse>(LYRICS_ROUTES.KUGOU.SONG_SEARCH, {
        params: { keyword, pagesize: 5, page: 1, plat: 0, version: 9108 },
        signal,
    });
    const songs = songRes.data?.data?.info;
    if (!Array.isArray(songs) || songs.length === 0) return null;

    const bestSong = pickBestSongInfo(songs, query.title, query.artist, query.durationMs);
    if (!bestSong) return null;

    for (const host of KUGOU_HOSTS) {
        if (signal.aborted) break;
        try {
            const candidates = await fetchCandidateList(
                host,
                {
                    ver: 1,
                    man: 'yes',
                    client: 'mobi',
                    keyword,
                    hash: bestSong.hash,
                    duration: bestSong.durationMs ?? query.durationMs,
                },
                signal
            );
            const selected = candidates ? select(candidates) : undefined;
            if (selected !== undefined) return selected;
        } catch {
            continue;
        }
    }

    return null;
}

/** Runs direct keyword search and mobile song-hash lookup concurrently, preferring exact hash matches when fast. */
async function searchKeywords<T>(
    keywords: string[],
    query: Pick<LyricsQuery, 'title' | 'artist' | 'durationMs'>,
    signal: AbortSignal | undefined,
    select: (candidates: KugouSearchCandidate[]) => T | undefined
): Promise<T | undefined> {
    const [primaryKeyword, ...restKeywords] = keywords;
    const baseAttempt =
        (baseUrl: string, keyword: string): LyricsAttempt<T> =>
        async (requestSignal: AbortSignal) => {
            const candidates = await fetchCandidateList(
                baseUrl,
                { ver: 1, man: 'yes', client: 'mobi', keyword, duration: query.durationMs },
                requestSignal
            );
            return candidates ? (select(candidates) ?? null) : null;
        };

    const attempts: LyricsAttempt<T>[] = [
        ...(primaryKeyword ? [baseAttempt(LYRICS_ROUTES.KUGOU.BASE, primaryKeyword)] : []),
        ...(primaryKeyword
            ? [(requestSignal: AbortSignal) => resolveSongHashSearch(primaryKeyword, query, requestSignal, select)]
            : []),
        ...restKeywords.map((keyword) => baseAttempt(LYRICS_ROUTES.KUGOU.BASE, keyword)),
        ...keywords.map((keyword) => baseAttempt(LYRICS_ROUTES.KUGOU.MIRROR_BASE, keyword)),
    ];

    const result = await firstPreferred(attempts, signal);
    return result ?? undefined;
}

/** An absent or invalid upstream duration provides no evidence for matching a recording. */
function candidateDurationMs(candidate: KugouSearchCandidate): number | undefined {
    const duration = candidate.duration;
    return typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : undefined;
}

function pickBestCandidate(candidates: KugouSearchCandidate[], query: LyricsQuery) {
    let best: { candidate: KugouSearchCandidate; durationMs?: number } | undefined;
    let bestScore = -Infinity;

    for (const candidate of candidates) {
        if (!candidate.id || !candidate.accesskey) continue;
        const durationMs = candidateDurationMs(candidate);
        // * Different recordings can share the same title and artist but have incompatible lyric timings.
        if (
            durationMs !== undefined &&
            query.durationMs !== undefined &&
            Math.abs(durationMs - query.durationMs) > MAX_DURATION_DELTA_MS
        )
            continue;

        const match = scoreTrackMatch({
            candidateTitle: candidate.song ?? '',
            candidateArtist: candidate.singer,
            candidateDurationMs: durationMs,
            queryTitle: query.title,
            queryArtist: query.artist,
            queryDurationMs: query.durationMs,
        });
        const score = match + (candidate.krctype === 2 ? 15 : 0);
        if (score > bestScore) {
            bestScore = score;
            best = { candidate, durationMs };
        }
    }
    return best;
}

function toSearchResults(candidates: KugouSearchCandidate[]): LyricsSearchCandidate[] | undefined {
    const items: LyricsSearchCandidate[] = [];
    for (const candidate of candidates) {
        if (!candidate.id || !candidate.song) continue;
        items.push({
            id: candidate.id,
            provider: 'kugou',
            title: candidate.song,
            artist: candidate.singer || 'Unknown Artist',
            duration_ms: candidateDurationMs(candidate),
            sync_levels: ['syllable', 'word', 'line'],
        });
    }
    return items.length ? items : undefined;
}

/* -------------------------------- Provider -------------------------------- */

/** Keyless KuGou provider for karaoke lyrics with word or syllable timing. */
export const kugouProvider: LyricsProvider = {
    id: 'kugou',
    name: 'Kugou',
    tier: 'direct',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],
    isConfigured: () => Boolean(env.KUGOU_KRC_KEY),

    async getLyrics(query, signal) {
        if (!env.KUGOU_KRC_KEY) return null;

        const { title, artist, durationMs } = query;
        const simplified = simplifyTrackName(title);
        const keywords = [
            `${artist} - ${title}`,
            simplified === title ? `${title} ${artist}` : `${artist} - ${simplified}`,
        ];
        const best = await searchKeywords(keywords, query, signal, (rows) => pickBestCandidate(rows, query));
        if (!best) return null;

        const { candidate } = best;
        const krc = await firstPreferred(
            KUGOU_HOSTS.map((host) => async (requestSignal: AbortSignal) => {
                const { data } = await client.get<KugouDownloadResponse>(`${host}${LYRICS_ROUTES.KUGOU.DOWNLOAD}`, {
                    params: {
                        ver: 1,
                        client: 'pc',
                        id: candidate.id,
                        accesskey: candidate.accesskey,
                        fmt: 'krc',
                        charset: 'utf8',
                    },
                    signal: requestSignal,
                });
                return data?.content ? (decryptKrc(data.content) ?? null) : null;
            }),
            signal
        );
        if (!krc) return null;

        return parseKrcDocument(krc, {
            providerId: candidate.id,
            title: candidate.song || title,
            artist: candidate.singer || artist,
            durationMs: best.durationMs ?? durationMs,
            language: candidate.language || undefined,
        });
    },

    async search({ q, artist, durationMs }, signal) {
        const keywords = artist ? [`${artist} - ${q}`, `${q} ${artist}`] : [q];
        return (
            (await searchKeywords(keywords, { title: q, artist: artist ?? '', durationMs }, signal, toSearchResults)) ??
            []
        );
    },
};
