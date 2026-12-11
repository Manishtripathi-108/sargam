import { env } from '../../../config/env';
import type { LyricsSearchCandidate, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type {
    QQMusicMobileSearchData,
    QQMusicPlayLyricInfoData,
    QQMusicRpcEnvelope,
    QQMusicSmartboxResponse,
    QQMusicSongItem,
} from '../../../types/lyrics';
import { buildSearchQueries, durationFromSeconds, scoreTrackMatch } from '../../../utils/lyrics';
import { createLyricsClient, firstPreferred } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import { processQQMusicLyricPayload, signQQPayload } from './qqmusic.crypto';
import { parseQQMusicLyrics } from './qqmusic.parser';
import { isAxiosError, isCancel } from 'axios';
import crypto from 'node:crypto';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_QIMEI36 = '8888888888888888';
const DEFAULT_UID = '3931641530';
const MUSICU_ENDPOINTS = [LYRICS_ROUTES.QQMUSIC.MUSICU, LYRICS_ROUTES.QQMUSIC.MUSICS] as const;

const webClient = createLyricsClient();
// The signed RPC body names the Android client. Its headers must describe the same client.
const rpcClient = createLyricsClient({
    browserHeaders: false,
    headers: { 'User-Agent': 'QQMusic 20090008(android 15)', 'Content-Type': 'application/json' },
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

function getRequestHeaders(): Record<string, string> {
    return {
        Referer: LYRICS_ROUTES.QQMUSIC.REFERER,
        Origin: LYRICS_ROUTES.QQMUSIC.ORIGIN,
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
            uid: DEFAULT_UID,
            format: 'json',
            inCharset: 'utf-8',
            outCharset: 'utf-8',
            QIMEI36: env.QQ_QIMEI36 ?? DEFAULT_QIMEI36,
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

    const params = { sign: signQQPayload(body) };
    const headers = getRequestHeaders();

    for (let i = 0; i < MUSICU_ENDPOINTS.length; i++) {
        if (signal?.aborted) break;
        try {
            // Sign and transmit the same serialized bytes. Axios receives a string, so the RPC client supplies its JSON media type.
            const res = await rpcClient.post<QQMusicRpcEnvelope<T>>(MUSICU_ENDPOINTS[i], body, {
                params,
                headers,
                signal,
            });
            const data = res.data?.req_0?.data ?? null;
            if (data !== null || i === MUSICU_ENDPOINTS.length - 1) return data;
        } catch (error) {
            if (signal?.aborted || isCancel(error) || i === MUSICU_ENDPOINTS.length - 1) {
                throw error;
            }
            if (!isAxiosError(error)) throw error;
        }
    }

    return null;
}

async function searchMobile(query: string, signal: AbortSignal): Promise<QQMusicSongItem[]> {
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

    const fallbackSongs = mobileData?.body?.song?.list;
    return Array.isArray(fallbackSongs) ? fallbackSongs : [];
}

async function searchSmartbox(query: string, signal: AbortSignal): Promise<QQMusicSongItem[]> {
    const res = await webClient.get<QQMusicSmartboxResponse>(LYRICS_ROUTES.QQMUSIC.SMARTBOX, {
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
}

/** Mobile results include album and duration. Smartbox suggestions supply track IDs when the catalog misses. */
function searchQQSongs<T>(terms: string[], select: (songs: QQMusicSongItem[]) => T | null, signal?: AbortSignal) {
    const attempts = [searchMobile, searchSmartbox].flatMap((search) =>
        terms.map((term) => async (requestSignal: AbortSignal) => select(await search(term, requestSignal)))
    );
    return firstPreferred(attempts, signal);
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

        const durationMs = durationFromSeconds(song.interval);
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

    return firstPreferred(
        attempts.map((param) => async (requestSignal: AbortSignal) => {
            const data = await callMusicu<QQMusicPlayLyricInfoData>(
                'music.musichallSong.PlayLyricInfo',
                'GetPlayLyricInfo',
                param,
                requestSignal
            );
            const rawQrc = typeof data?.qrc === 'string' && data.qrc ? data.qrc : undefined;
            const rawLrc = typeof data?.lyric === 'string' && data.lyric ? data.lyric : undefined;
            const candidate = rawQrc ?? rawLrc;
            return candidate ? processQQMusicLyricPayload(candidate) : null;
        }),
        signal
    );
}

/* -------------------------------- Provider -------------------------------- */

const hasQQCryptoConfig = (): boolean =>
    Boolean(env.QQ_3DES_KEY && env.QQ_SIGN_XOR_BYTES && env.QQ_SIGN_PART1_INDEXES && env.QQ_SIGN_PART2_INDEXES);

/**
 * Direct QQ Music provider (`u.y.qq.com` / `c.y.qq.com`) supporting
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
        const terms = buildSearchQueries(query.title, query.artist, query.album).slice(0, 2);
        const matched = await searchQQSongs(terms, (rows) => pickBestQQSong(rows, query), signal);

        if (!matched || signal?.aborted) return null;

        const qrcContent = await fetchQrcContent(matched, signal);
        if (!qrcContent) return null;

        const providerId = matched.mid || String(matched.id);
        return parseQQMusicLyrics(qrcContent, {
            providerId,
            title: normalizeSongTitle(matched) || query.title,
            artist: normalizeSongArtists(matched) || query.artist,
            album: normalizeSongAlbum(matched) ?? query.album,
            durationMs: durationFromSeconds(matched.interval) ?? query.durationMs,
        });
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        if (!hasQQCryptoConfig()) return [];
        const term = query.artist ? `${query.q} ${query.artist}` : query.q;
        const songs = (await searchQQSongs([term], (rows) => (rows.length ? rows : null), signal)) ?? [];

        return songs
            .filter((song) => Boolean((song.mid || song.id > 0) && normalizeSongTitle(song)))
            .map((song) => {
                const album = normalizeSongAlbum(song);
                const durationMs = durationFromSeconds(song.interval);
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
