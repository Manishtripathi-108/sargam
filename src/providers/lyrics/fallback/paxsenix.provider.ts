import { env } from '../../../config/env';
import type {
    LyricBackgroundLine,
    LyricLine,
    LyricsAgent,
    LyricsSearchCandidate,
    LyricsSection,
    LyricsSyncLevel,
    NormalizedLyricsDocument,
} from '../../../types/core/lyrics.model';
import type {
    ITunesSearchResponse,
    ITunesTrack,
    PaxSenixLine,
    PaxSenixResponse,
    PaxSenixWord,
} from '../../../types/lyrics';
import { createHttpClient } from '../../../utils/http.utils';
import {
    buildNormalizedLyrics,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    normalizeTtmlResponse,
    parseEnhancedLrc,
    parseLrc,
    parsePlainLyrics,
    scoreTrackMatch,
    simplifyTrackName,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../../utils/lyrics';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from '../lyrics.types';
import ITUNES_SEARCH_URL from './paxsenix.routes';

/* ------------------------------- Constants -------------------------------- */

const MAX_DURATION_DELTA_MS = 12_000;

const client = createHttpClient({
    browserHeaders: false,
    headers: { Accept: 'application/json, text/plain, */*' },
});

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string | null {
    return env.PAXSENIX_BASE_URL ? env.PAXSENIX_BASE_URL.replace(/\/$/, '') : null;
}

async function searchITunesCatalog(term: string, limit: number, signal?: AbortSignal): Promise<ITunesTrack[]> {
    try {
        const res = await client.get<ITunesSearchResponse>(ITUNES_SEARCH_URL, {
            params: { term, entity: 'song', limit },
            signal,
        });
        return Array.isArray(res.data?.results) ? res.data.results : [];
    } catch {
        return [];
    }
}

function buildWordsFromTokens(tokens: PaxSenixWord[]): ReturnType<typeof mergeSyllablePiecesToWords> {
    const pieces: TimedSyllablePiece[] = [];
    for (const token of tokens) {
        if (typeof token.text !== 'string' || typeof token.timestamp !== 'number') continue;
        const startMs = Math.round(token.timestamp);
        const endMs =
            typeof token.endtime === 'number'
                ? Math.round(token.endtime)
                : Math.round(token.timestamp + (token.duration ?? 0));
        pieces.push({
            text: token.part ? token.text : `${token.text} `,
            startMs,
            endMs,
        });
    }
    return mergeSyllablePiecesToWords(pieces);
}

function parseJsonContent(
    rows: PaxSenixLine[],
    data: PaxSenixResponse,
    appleId: string,
    query: LyricsQuery
): NormalizedLyricsDocument | null {
    const lines: LyricLine[] = [];
    const sectionsMap = new Map<string, LyricsSection>();
    let anyWords = false;
    let anySyllables = false;

    for (const row of rows) {
        if (!Array.isArray(row.text)) continue;

        const leadWords = buildWordsFromTokens(row.text);
        const bgWords = Array.isArray(row.backgroundText) ? buildWordsFromTokens(row.backgroundText) : [];
        if (leadWords.length === 0) continue;

        anyWords = true;
        if (leadWords.some((w) => (w.syllables?.length ?? 0) > 1)) anySyllables = true;

        if (row.structure && typeof row.sectionBegin === 'number' && typeof row.sectionEnd === 'number') {
            const key = `${row.structure}:${row.sectionBegin}`;
            if (!sectionsMap.has(key)) {
                sectionsMap.set(key, {
                    name: row.structure,
                    start_ms: Math.round(row.sectionBegin),
                    end_ms: Math.round(row.sectionEnd),
                });
            }
        }

        const background: LyricBackgroundLine | undefined =
            bgWords.length > 0
                ? {
                      text: bgWords.map((w) => w.text).join(' '),
                      start_ms: bgWords[0].start_ms,
                      end_ms: bgWords[bgWords.length - 1].end_ms,
                      words: bgWords,
                  }
                : undefined;

        const startMs = leadWords[0].start_ms;
        const endMs =
            typeof row.endtime === 'number' ? Math.round(row.endtime) : leadWords[leadWords.length - 1].end_ms;

        lines.push({
            text: leadWords.map((w) => w.text).join(' '),
            start_ms: startMs,
            end_ms: endMs,
            ...(row.agent ? { singer: row.agent } : {}),
            ...(row.structure ? { section: row.structure } : {}),
            words: leadWords,
            ...(background ? { background } : {}),
        });
    }

    if (lines.length === 0) return null;

    const agents: LyricsAgent[] = (data.metadata?.agents ?? [])
        .filter((a): a is { id: string; type?: string; name?: string } => Boolean(a.id))
        .map((a) => ({ id: a.id, type: a.type ?? 'person', ...(a.name ? { name: a.name } : {}) }));

    const syncLevel: LyricsSyncLevel = anySyllables ? 'syllable' : anyWords ? 'word' : 'line';

    return buildNormalizedLyrics({
        provider: 'paxsenix',
        syncLevel,
        lines: markInstrumentalGaps(splitBackgroundVocals(lines)),
        ttmlXml: data.ttmlContent,
        plainText: data.plain,
        lrcText: data.lrc,
        elrcText: data.elrc,
        metadata: {
            provider_id: appleId,
            upstream_source: data.source ?? 'Apple Music',
            title: query.title,
            artist: query.artist,
            album: query.album,
            duration_ms: data.metadata?.duration ?? query.durationMs,
            language: data.metadata?.language,
            songwriters: data.metadata?.songwriters,
            agents,
            sections: Array.from(sectionsMap.values()),
        },
    });
}

/* -------------------------------- Provider -------------------------------- */

/**
 * Secondary fallback PaxSenix Apple Music proxy (`PAXSENIX_BASE_URL`) paired with
 * iTunes catalog matching. Skipped cleanly whenever `PAXSENIX_BASE_URL` is unset.
 */
export const paxSenixProvider: LyricsProvider = {
    id: 'paxsenix',
    name: 'PaxSenix',
    tier: 'fallback',
    supportedFormats: ['plain', 'lrc', 'elrc', 'ttml', 'structured'],

    isConfigured: () => Boolean(getBaseUrl()),

    async getLyrics(query: LyricsQuery, signal?: AbortSignal): Promise<NormalizedLyricsDocument | null> {
        const baseUrl = getBaseUrl();
        if (!baseUrl) return null;

        const searchTerm = [simplifyTrackName(query.title), simplifyTrackName(query.artist)].filter(Boolean).join(' ');
        const candidates = await searchITunesCatalog(searchTerm, 10, signal);
        if (candidates.length === 0 || signal?.aborted) return null;

        let bestTrack: ITunesTrack | null = null;
        let bestScore = -Infinity;

        for (const candidate of candidates) {
            if (!candidate.trackId || !candidate.trackName) continue;
            if (
                query.durationMs &&
                query.durationMs > 0 &&
                candidate.trackTimeMillis &&
                Math.abs(candidate.trackTimeMillis - query.durationMs) > MAX_DURATION_DELTA_MS
            ) {
                continue;
            }

            const score = scoreTrackMatch({
                candidateTitle: candidate.trackName,
                candidateArtist: candidate.artistName,
                candidateAlbum: candidate.collectionName,
                candidateDurationMs: candidate.trackTimeMillis,
                queryTitle: query.title,
                queryArtist: query.artist,
                queryAlbum: query.album,
                queryDurationMs: query.durationMs,
            });
            if (score > bestScore) {
                bestScore = score;
                bestTrack = candidate;
            }
        }

        if (!bestTrack?.trackId || signal?.aborted) return null;
        const appleId = String(bestTrack.trackId);

        try {
            const res = await client.get<PaxSenixResponse>(`${baseUrl}/apple-music/lyrics`, {
                params: { id: appleId, ...(query.format === 'ttml' ? { ttml: true } : {}) },
                signal,
            });
            const data = res.data;
            if (!data) return null;

            const ttmlRaw =
                typeof data.ttmlContent === 'string' && data.ttmlContent.trim()
                    ? data.ttmlContent
                    : typeof data.content === 'string' && data.content.trim().startsWith('<')
                      ? data.content
                      : null;

            if (ttmlRaw) {
                const normalized = normalizeTtmlResponse({
                    provider: 'paxsenix',
                    ttml: ttmlRaw,
                    upstreamSource: data.source ?? 'Apple Music',
                    metadata: {
                        provider_id: appleId,
                        title: bestTrack.trackName ?? query.title,
                        artist: bestTrack.artistName ?? query.artist,
                        album: bestTrack.collectionName ?? query.album,
                        duration_ms: data.metadata?.duration ?? bestTrack.trackTimeMillis ?? query.durationMs,
                        language: data.metadata?.language,
                        songwriters: data.metadata?.songwriters,
                    },
                });
                if (normalized) return normalized;
            }

            const resolvedMeta = {
                provider_id: appleId,
                upstream_source: data.source ?? 'Apple Music',
                title: bestTrack.trackName ?? query.title,
                artist: bestTrack.artistName ?? query.artist,
                album: bestTrack.collectionName ?? query.album,
                duration_ms: data.metadata?.duration ?? bestTrack.trackTimeMillis ?? query.durationMs,
                language: data.metadata?.language,
                songwriters: data.metadata?.songwriters,
            };

            if (Array.isArray(data.content)) {
                const parsedJson = parseJsonContent(data.content, data, appleId, query);
                if (parsedJson) return parsedJson;
            }

            for (const elrcRaw of [data.elrcMultiPerson, data.elrc]) {
                if (typeof elrcRaw === 'string' && elrcRaw.trim()) {
                    const parsedElrc = parseEnhancedLrc(elrcRaw);
                    if (parsedElrc) {
                        return buildNormalizedLyrics({
                            provider: 'paxsenix',
                            syncLevel: 'word',
                            lines: markInstrumentalGaps(splitBackgroundVocals(parsedElrc.lines)),
                            plainText: data.plain,
                            lrcText: data.lrc,
                            elrcText: elrcRaw,
                            metadata: resolvedMeta,
                        });
                    }
                }
            }

            if (typeof data.lrc === 'string' && data.lrc.trim()) {
                const parsedLrc = parseLrc(data.lrc);
                if (parsedLrc.lines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'paxsenix',
                        syncLevel: parsedLrc.hasWordSync ? 'word' : 'line',
                        lines: splitBackgroundVocals(parsedLrc.lines),
                        plainText: data.plain,
                        lrcText: data.lrc,
                        metadata: resolvedMeta,
                    });
                }
            }

            if (typeof data.plain === 'string' && data.plain.trim()) {
                const plainLines = parsePlainLyrics(data.plain);
                if (plainLines.length > 0) {
                    return buildNormalizedLyrics({
                        provider: 'paxsenix',
                        syncLevel: 'unsynced',
                        lines: plainLines,
                        plainText: data.plain,
                        metadata: resolvedMeta,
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

        const term = query.artist ? `${query.q} ${query.artist}` : query.q;
        const tracks = await searchITunesCatalog(term, 10, signal);

        return tracks
            .filter((item): item is Required<Pick<ITunesTrack, 'trackId' | 'trackName'>> & ITunesTrack =>
                Boolean(item.trackId && item.trackName)
            )
            .map((item) => ({
                id: String(item.trackId),
                provider: 'paxsenix',
                title: item.trackName,
                artist: item.artistName ?? 'Unknown Artist',
                ...(item.collectionName ? { album: item.collectionName } : {}),
                ...(item.trackTimeMillis ? { duration_ms: item.trackTimeMillis } : {}),
                sync_levels: ['syllable', 'word', 'line', 'unsynced'],
            }));
    },
};
