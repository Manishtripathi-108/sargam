import { env } from '../../../config/env';
import type { LyricsSearchCandidate, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type {
    QQMusicMobileSearchData,
    QQMusicPlayLyricInfoData,
    QQMusicRpcEnvelope,
    QQMusicSmartboxResponse,
    QQMusicSongItem,
} from '../../../types/lyrics';
import { buildSearchQueries, scoreTrackMatch } from '../../../utils/lyrics';
import { createLyricsClient } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import { processQQMusicLyricPayload, signQQPayload } from './qqmusic.crypto';
import { parseQQMusicLyrics } from './qqmusic.parser';
import crypto from 'node:crypto';

/* ------------------------------- Constants -------------------------------- */

const client = createLyricsClient({
    browserHeaders: false,
    headers: { Accept: 'application/json' },
});

/* ------------------------------- Helpers ---------------------------------- */

function createSearchId(): string {
    const e = Math.floor(Math.random() * 20) + 1;
    const n = Math.floor(Math.random() * 4_194_304);
    const rem = Date.now() % 86_400_000;
    return String(e * 18_014_398_509_481_984 + n * 4_294_967_296 + rem);
}

function createGuid(): string {
    return crypto.randomBytes(16).toString('hex');
}

function getRequestHeaders(contentType?: string): Record<string, string> {
    return {
        Referer: LYRICS_ROUTES.QQMUSIC.REFERER,
        Origin: LYRICS_ROUTES.QQMUSIC.ORIGIN,
        'User-Agent': 'QQMusic 20090008(android 15)',
        ...(contentType ? { 'Content-Type': contentType } : {}),
        ...(env.QQ_COOKIE ? { Cookie: env.QQ_COOKIE } : {}),
    };
}

async function callMusicu<T>(moduleName: string, method: string, param: Record<string, unknown>, signal?: AbortSignal) {
    const guid = createGuid();
    const body = JSON.stringify({
        comm: {
            ct: '11',
            cv: '20090008',
            v: '20090008',
            chid: '10003505',
            tmeAppID: 'qqmusic',
            tmeLoginType: '2',
            ...(env.QQ_QIMEI36 ? { QIMEI36: env.QQ_QIMEI36 } : {}),
            traceid: `10002_${guid}_${Math.floor(Date.now() / 1_000)}`,
            OpenUDID: guid,
            udid: guid,
            OpenUDID2: guid,
            aid: guid.slice(0, 16),
            phonetype: 'V2408A',
            os_ver: '15',
        },
        req_0: { module: moduleName, method, param },
    });

    const res = await client.post<QQMusicRpcEnvelope<T>>(LYRICS_ROUTES.QQMUSIC.MUSICU, body, {
        params: { sign: signQQPayload(body) },
        headers: getRequestHeaders('application/json'),
        signal,
    });

    return res.data?.req_0?.data ?? null;
}

async function searchQQSongs(query: string, signal?: AbortSignal): Promise<QQMusicSongItem[]> {
    try {
        const mobileData = await callMusicu<QQMusicMobileSearchData>(
            'music.search.SearchCgiService',
            'DoSearchForQQMusicMobile',
            {
                searchid: createSearchId(),
                query,
                search_type: 0,
                num_per_page: 10,
                page_num: 1,
                highlight: 1,
                grp: 1,
            },
            signal
        );
        const songs = mobileData?.body?.item_song;
        if (Array.isArray(songs) && songs.length > 0) return songs;
    } catch {
        // Fall through to Smartbox endpoint on mobile RPC failure.
    }

    if (signal?.aborted) return [];

    try {
        const res = await client.get<QQMusicSmartboxResponse>(LYRICS_ROUTES.QQMUSIC.SMARTBOX, {
            params: { key: query, format: 'json' },
            headers: getRequestHeaders(),
            signal,
        });
        const items = res.data?.data?.song?.itemlist ?? [];
        return items
            .filter((item): item is { mid: string; name?: string; singer?: string } => Boolean(item.mid))
            .map((item) => ({
                id: 0,
                mid: item.mid,
                title: item.name ?? '',
                interval: 0,
                singer: item.singer ? [{ name: item.singer }] : [],
            }));
    } catch {
        return [];
    }
}

function normalizeSongTitle(song: QQMusicSongItem): string {
    return (song.title || song.name || '').trim();
}

function normalizeSongArtists(song: QQMusicSongItem): string {
    return (song.singer ?? [])
        .map((s) => s.name)
        .filter(Boolean)
        .join(', ');
}

function normalizeSongAlbum(song: QQMusicSongItem): string | undefined {
    const album = (song.album?.title || song.album?.name || '').trim();
    return album || undefined;
}

function pickBestQQSong(songs: QQMusicSongItem[], query: LyricsQuery): QQMusicSongItem | null {
    let best: QQMusicSongItem | null = null;
    let bestScore = -Infinity;

    for (const song of songs) {
        const title = normalizeSongTitle(song);
        if (!title || (!song.mid && song.id <= 0)) continue;

        const durationMs = song.interval > 0 ? song.interval * 1_000 : undefined;
        const score = scoreTrackMatch({
            candidateTitle: title,
            candidateArtist: normalizeSongArtists(song),
            candidateAlbum: normalizeSongAlbum(song),
            candidateDurationMs: durationMs,
            queryTitle: query.title,
            queryArtist: query.artist,
            queryAlbum: query.album,
            queryDurationMs: query.durationMs,
        });

        if (score > bestScore) {
            bestScore = score;
            best = song;
        }
    }

    return best;
}

async function fetchQrcContent(song: QQMusicSongItem, signal?: AbortSignal): Promise<string | null> {
    const baseParam = {
        crypt: 1,
        ct: 11,
        cv: 20090008,
        lrc_t: 0,
        qrc: 1,
        qrc_t: 0,
        roma: 0,
        roma_t: 0,
        trans: 0,
        trans_t: 0,
        type: 1,
    };

    const attempts: Array<Record<string, unknown>> = [];
    if (song.mid) attempts.push({ ...baseParam, songMid: song.mid });
    if (song.id > 0) attempts.push({ ...baseParam, songId: song.id });

    for (const param of attempts) {
        if (signal?.aborted) return null;
        try {
            const data = await callMusicu<QQMusicPlayLyricInfoData>(
                'music.musichallSong.PlayLyricInfo',
                'GetPlayLyricInfo',
                param,
                signal
            );
            const rawQrc = typeof data?.qrc === 'string' && data.qrc ? data.qrc : undefined;
            const rawLrc = typeof data?.lyric === 'string' && data.lyric ? data.lyric : undefined;
            const candidate = rawQrc ?? rawLrc;
            if (!candidate) continue;

            const processed = processQQMusicLyricPayload(candidate);
            if (processed) return processed;
        } catch {
            // Try next identifier (`songId` fallback when `songMid` fails).
        }
    }

    return null;
}

/* -------------------------------- Provider -------------------------------- */

const hasQQCryptoConfig = (): boolean =>
    Boolean(env.QQ_3DES_KEY && env.QQ_SIGN_XOR_BYTES && env.QQ_SIGN_PART1_INDEXES && env.QQ_SIGN_PART2_INDEXES);

/**
 * Direct keyless QQ Music provider (`u.y.qq.com` / `c.y.qq.com`) supporting
 * TripleDES QRC decryption, word/syllable synchronization, and multi-singer annotations.
 */
export const qqmusicProvider: LyricsProvider = {
    id: 'qqmusic',
    name: 'QQ Music',
    tier: 'direct',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: hasQQCryptoConfig,

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        if (!hasQQCryptoConfig()) return null;
        const queries = buildSearchQueries(query.title, query.artist, query.album);
        let matched: QQMusicSongItem | null = null;

        for (const q of queries.slice(0, 2)) {
            if (signal?.aborted) break;
            const songs = await searchQQSongs(q, signal);
            if (songs.length > 0) {
                matched = pickBestQQSong(songs, query);
                if (matched) break;
            }
        }

        if (!matched || signal?.aborted) return null;

        const qrcContent = await fetchQrcContent(matched, signal);
        if (!qrcContent) return null;

        const providerId = matched.mid || String(matched.id);
        return parseQQMusicLyrics(qrcContent, {
            providerId,
            title: normalizeSongTitle(matched) || query.title,
            artist: normalizeSongArtists(matched) || query.artist,
            album: normalizeSongAlbum(matched) ?? query.album,
            durationMs: matched.interval > 0 ? matched.interval * 1_000 : query.durationMs,
        });
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        if (!hasQQCryptoConfig()) return [];
        const term = query.artist ? `${query.q} ${query.artist}` : query.q;
        const songs = await searchQQSongs(term, signal);

        return songs
            .filter((song) => Boolean((song.mid || song.id > 0) && normalizeSongTitle(song)))
            .map((song) => {
                const album = normalizeSongAlbum(song);
                const durationMs = song.interval > 0 ? song.interval * 1_000 : undefined;
                return {
                    id: song.mid || String(song.id),
                    provider: 'qqmusic',
                    title: normalizeSongTitle(song),
                    artist: normalizeSongArtists(song) || 'Unknown Artist',
                    ...(album ? { album } : {}),
                    ...(durationMs ? { duration_ms: durationMs } : {}),
                    sync_levels: ['syllable', 'word', 'line'],
                };
            });
    },
};
