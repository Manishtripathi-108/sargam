import { env } from '../../../config/env';
import type { LyricsSearchCandidate, NormalizedLyricsDocument } from '../../../types/core/lyrics.model';
import type { KugouDownloadResponse, KugouSearchCandidate, KugouSearchResponse } from '../../../types/lyrics';
import { buildSearchQueries, scoreTrackMatch, simplifyTrackName } from '../../../utils/lyrics';
import { createLyricsClient } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import { decryptKrc, parseKrcDocument } from './kugou.parser';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 12_000;

const client = createLyricsClient({
    browserHeaders: false,
    headers: { Accept: 'application/json' },
});

/* -------------------------------- Helpers --------------------------------- */

function buildKugouKeywords(title: string, artist?: string, album?: string): string[] {
    const cleanTitle = title.trim();
    const cleanArtist = artist?.trim() ?? '';
    const simplified = simplifyTrackName(cleanTitle);

    const out: string[] = [];
    const add = (value: string) => {
        const trimmed = value.trim();
        if (trimmed && !out.includes(trimmed)) out.push(trimmed);
    };

    // * Kugou's index strongly expects `Artist - Title` format before plain queries.
    if (cleanArtist && cleanTitle) add(`${cleanArtist} - ${cleanTitle}`);
    if (cleanArtist && simplified !== cleanTitle) add(`${cleanArtist} - ${simplified}`);
    for (const q of buildSearchQueries(cleanTitle, cleanArtist, album)) add(q);

    return out;
}

async function searchKugouCandidates(
    keyword: string,
    durationMs?: number,
    signal?: AbortSignal
): Promise<KugouSearchCandidate[]> {
    try {
        const params: Record<string, string | number> = {
            ver: 1,
            man: 'yes',
            client: 'mobi',
            keyword,
        };
        if (durationMs && durationMs > 0) params.duration = Math.round(durationMs);

        const res = await client.get<KugouSearchResponse>(LYRICS_ROUTES.KUGOU.SEARCH, { params, signal });
        return Array.isArray(res.data?.candidates) ? res.data.candidates : [];
    } catch {
        return [];
    }
}

function pickBestCandidate(candidates: KugouSearchCandidate[], query: LyricsQuery): KugouSearchCandidate | null {
    let best: KugouSearchCandidate | null = null;
    let bestScore = -Infinity;

    for (const candidate of candidates) {
        if (!candidate.id || !candidate.accesskey) continue;

        const durMs = typeof candidate.duration === 'number' && candidate.duration > 0 ? candidate.duration : undefined;
        if (
            query.durationMs &&
            query.durationMs > 0 &&
            durMs &&
            Math.abs(durMs - query.durationMs) > MAX_DURATION_DELTA_MS
        ) {
            continue;
        }

        const score =
            scoreTrackMatch({
                candidateTitle: candidate.song ?? query.title,
                candidateArtist: candidate.singer,
                candidateDurationMs: durMs,
                queryTitle: query.title,
                queryArtist: query.artist,
                queryDurationMs: query.durationMs,
            }) + (candidate.krctype === 2 ? 15 : 0);

        if (score > bestScore) {
            bestScore = score;
            best = candidate;
        }
    }

    return best;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Direct keyless Kugou provider (`lyrics.kugou.com`) delivering word/syllable-timed KRC
 * via XOR + zlib decryption.
 */
export const kugouProvider: LyricsProvider = {
    id: 'kugou',
    name: 'Kugou',
    tier: 'direct',
    supportedFormats: ['plain', 'lrc', 'elrc', 'structured'],

    isConfigured: () => Boolean(env.KUGOU_KRC_KEY),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        if (!env.KUGOU_KRC_KEY) return null;
        const queries = buildKugouKeywords(query.title, query.artist, query.album);
        const pool: KugouSearchCandidate[] = [];

        for (const keyword of queries.slice(0, 2)) {
            if (signal?.aborted) break;
            const results = await searchKugouCandidates(keyword, query.durationMs, signal);
            if (results.length > 0) {
                pool.push(...results);
                break;
            }
        }

        const best = pickBestCandidate(pool, query);
        if (!best) return null;

        try {
            const res = await client.get<KugouDownloadResponse>(LYRICS_ROUTES.KUGOU.DOWNLOAD, {
                params: {
                    ver: 1,
                    client: 'pc',
                    id: best.id,
                    accesskey: best.accesskey,
                    fmt: 'krc',
                    charset: 'utf8',
                },
                signal,
            });
            if (!res.data?.content) return null;

            const krcText = decryptKrc(res.data.content);
            if (!krcText) return null;

            return parseKrcDocument(krcText, {
                providerId: best.id,
                title: best.song || query.title,
                artist: best.singer || query.artist,
                durationMs: best.duration && best.duration > 0 ? best.duration : query.durationMs,
                language: best.language || undefined,
            });
        } catch {
            return null;
        }
    },

    async search(query: LyricsSearchQuery, signal?: AbortSignal): Promise<LyricsSearchCandidate[]> {
        const keyword = query.artist ? `${query.artist} - ${query.q}` : query.q;
        let candidates = await searchKugouCandidates(keyword, query.durationMs, signal);
        if (candidates.length === 0 && query.artist) {
            candidates = await searchKugouCandidates(`${query.q} ${query.artist}`, query.durationMs, signal);
        }

        return candidates
            .filter((item) => Boolean(item.id && item.song))
            .map((item) => ({
                id: item.id,
                provider: 'kugou',
                title: item.song!,
                artist: item.singer || 'Unknown Artist',
                ...(item.duration && item.duration > 0 ? { duration_ms: item.duration } : {}),
                sync_levels: ['syllable', 'word', 'line'],
            }));
    },
};
