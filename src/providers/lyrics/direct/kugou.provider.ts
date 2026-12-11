import { env } from '../../../config/env';
import type { LyricsSearchCandidate } from '../../../types/core/lyrics.model';
import type { KugouDownloadResponse, KugouSearchCandidate, KugouSearchResponse } from '../../../types/lyrics';
import { scoreTrackMatch, simplifyTrackName } from '../../../utils/lyrics';
import { createLyricsClient, firstPreferred } from '../lyrics.http';
import LYRICS_ROUTES from '../lyrics.routes';
import type { LyricsProvider, LyricsQuery } from '../lyrics.types';
import { decryptKrc, parseKrcDocument } from './kugou.parser';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 12_000;
const client = createLyricsClient({ baseURL: LYRICS_ROUTES.KUGOU.BASE });

/* ----------------------------- Keyword Search ----------------------------- */

/** Starts both keyword variants together, consuming them in KuGou's preferred order. */
async function searchKeywords<T>(
    keywords: string[],
    durationMs: number | undefined,
    signal: AbortSignal | undefined,
    select: (candidates: KugouSearchCandidate[]) => T | undefined
): Promise<T | undefined> {
    const result = await firstPreferred(
        keywords.map((keyword) => async (requestSignal: AbortSignal) => {
            const { data } = await client.get<KugouSearchResponse>(LYRICS_ROUTES.KUGOU.SEARCH, {
                params: { ver: 1, man: 'yes', client: 'mobi', keyword, duration: durationMs },
                signal: requestSignal,
            });
            return Array.isArray(data?.candidates) ? (select(data.candidates) ?? null) : null;
        }),
        signal
    );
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
        const best = await searchKeywords(keywords, durationMs, signal, (rows) => pickBestCandidate(rows, query));
        if (!best) return null;

        const { candidate } = best;
        const { data } = await client.get<KugouDownloadResponse>(LYRICS_ROUTES.KUGOU.DOWNLOAD, {
            params: {
                ver: 1,
                client: 'pc',
                id: candidate.id,
                accesskey: candidate.accesskey,
                fmt: 'krc',
                charset: 'utf8',
            },
            signal,
        });
        const krc = data?.content && decryptKrc(data.content);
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
        return (await searchKeywords(keywords, durationMs, signal, toSearchResults)) ?? [];
    },
};
