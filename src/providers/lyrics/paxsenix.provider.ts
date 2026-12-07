import { env } from '../../config/env';
import type {
    LyricBackgroundLine,
    LyricLine,
    Lyrics,
    LyricsAgent,
    LyricsSearchItem,
    LyricsSection,
    LyricsSyncType,
} from '../../types/core/lyrics.model';
import {
    buildUnifiedLyrics,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    parseEnhancedLrc,
    parseLrc,
    parsePlainLyrics,
    scoreTrackMatch,
    simplifyTrackName,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../utils/lyrics.utils';
import { createLyricsHttpClient, normalizeTtmlResponse } from './lyrics.http';
import type { LyricsProvider, LyricsQuery, LyricsSearchQuery } from './lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_PAXSENIX_BASE_URL = 'https://lyrics.paxsenix.org';
const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';
const MAX_DURATION_DELTA_MS = 12_000;

const client = createLyricsHttpClient();

/* --------------------------------- Types ---------------------------------- */

type ITunesTrack = {
    trackId?: number;
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    trackTimeMillis?: number;
};

type ITunesSearchResponse = {
    results?: ITunesTrack[];
};

type PaxSenixWord = {
    text?: string;
    timestamp?: number;
    endtime?: number;
    duration?: number;
    part?: boolean;
};

type PaxSenixLine = {
    agent?: string;
    background?: boolean;
    backgroundText?: PaxSenixWord[];
    duration?: number;
    endtime?: number;
    key?: string;
    sectionBegin?: number;
    sectionEnd?: number;
    structure?: string;
    text?: PaxSenixWord[] | string;
};

type PaxSenixResponse = {
    content?: PaxSenixLine[] | string;
    ttmlContent?: string;
    elrcMultiPerson?: string;
    elrc?: string;
    lrc?: string;
    plain?: string;
    source?: string;
    type?: string;
    metadata?: {
        agents?: Array<{ id?: string; type?: string; name?: string }>;
        duration?: number;
        language?: string;
        songwriters?: string[];
    };
};

/* -------------------------------- Helpers --------------------------------- */

function getBaseUrl(): string {
    return (env.PAXSENIX_BASE_URL ?? DEFAULT_PAXSENIX_BASE_URL).replace(/\/$/, '');
}

async function searchITunesCatalog(term: string, limit: number): Promise<ITunesTrack[]> {
    try {
        const res = await client.get<ITunesSearchResponse>(ITUNES_SEARCH_URL, {
            params: { term, entity: 'song', limit },
        });
        return Array.isArray(res.data?.results) ? res.data.results : [];
    } catch {
        return [];
    }
}

function buildWordsFromPaxSenixTokens(tokens: PaxSenixWord[]): ReturnType<typeof mergeSyllablePiecesToWords> {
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

function parsePaxSenixJsonContent(
    rows: PaxSenixLine[],
    data: PaxSenixResponse,
    trackId: string,
    query?: LyricsQuery
): Lyrics | null {
    const lines: LyricLine[] = [];
    const sectionsMap = new Map<string, LyricsSection>();
    let anyWords = false;
    let anySyllables = false;

    for (const row of rows) {
        if (!Array.isArray(row.text)) continue;

        const leadWords = buildWordsFromPaxSenixTokens(row.text);
        const bgWords = Array.isArray(row.backgroundText) ? buildWordsFromPaxSenixTokens(row.backgroundText) : [];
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

        const background: LyricBackgroundLine | null =
            bgWords.length > 0
                ? {
                      text: bgWords.map((w) => w.text).join(' '),
                      start_ms: bgWords[0].start_ms,
                      end_ms: bgWords[bgWords.length - 1].end_ms,
                      words: bgWords,
                  }
                : null;

        const startMs = leadWords[0].start_ms;
        const endMs =
            typeof row.endtime === 'number' ? Math.round(row.endtime) : leadWords[leadWords.length - 1].end_ms;

        lines.push({
            text: leadWords.map((w) => w.text).join(' '),
            start_ms: startMs,
            end_ms: endMs,
            singer: row.agent ?? null,
            section: row.structure ?? null,
            words: leadWords,
            background,
        });
    }

    if (lines.length === 0) return null;

    const processed = markInstrumentalGaps(splitBackgroundVocals(lines));
    const agents: LyricsAgent[] = (data.metadata?.agents ?? [])
        .filter((a): a is { id: string; type?: string; name?: string } => Boolean(a.id))
        .map((a) => ({ id: a.id, type: a.type ?? 'person', name: a.name ?? null }));

    const syncType: LyricsSyncType = anySyllables ? 'syllable' : anyWords ? 'word' : 'line';

    return buildUnifiedLyrics({
        source: 'paxsenix',
        syncType,
        lines: processed,
        ttml: data.ttmlContent ?? null,
        plainOverride: data.plain ?? null,
        lrcOverride: data.lrc ?? null,
        elrcOverride: data.elrc ?? null,
        metadata: {
            provider_id: trackId,
            upstream_source: data.source ?? 'Apple Music',
            track_name: query?.track ?? null,
            artist_name: query?.artist ?? null,
            album_name: query?.album ?? null,
            duration_ms: data.metadata?.duration ?? query?.durationMs ?? null,
            language: data.metadata?.language ?? null,
            songwriters: data.metadata?.songwriters ?? [],
            agents,
            sections: Array.from(sectionsMap.values()),
        },
    });
}

async function fetchPaxSenixByAppleId(appleId: string, query?: LyricsQuery): Promise<Lyrics | null> {
    try {
        const res = await client.get<PaxSenixResponse>(`${getBaseUrl()}/apple-music/lyrics`, {
            params: { id: appleId },
        });
        const data = res.data;
        if (!data) return null;

        const metaAgents: LyricsAgent[] = (data.metadata?.agents ?? [])
            .filter((a): a is { id: string; type?: string; name?: string } => Boolean(a.id))
            .map((a) => ({ id: a.id, type: a.type ?? 'person', name: a.name ?? null }));

        // 1. Prefer raw TTML when present (captures full XML structure + translations).
        const ttmlRaw =
            typeof data.ttmlContent === 'string' && data.ttmlContent.trim()
                ? data.ttmlContent
                : typeof data.content === 'string' && data.content.trim().startsWith('<')
                  ? data.content
                  : null;

        if (ttmlRaw) {
            const normalized = normalizeTtmlResponse({
                source: 'paxsenix',
                ttml: ttmlRaw,
                upstreamSource: data.source ?? 'Apple Music',
                metadata: {
                    provider_id: appleId,
                    track_name: query?.track ?? null,
                    artist_name: query?.artist ?? null,
                    album_name: query?.album ?? null,
                    duration_ms: data.metadata?.duration ?? query?.durationMs ?? null,
                    language: data.metadata?.language ?? null,
                    songwriters: data.metadata?.songwriters ?? [],
                    agents: metaAgents,
                },
            });
            if (normalized) return normalized;
        }

        // 2. Structured PaxSenix JSON token array (`content: [...]`).
        if (Array.isArray(data.content)) {
            const parsedJson = parsePaxSenixJsonContent(data.content, data, appleId, query);
            if (parsedJson) return parsedJson;
        }

        // 3. Fallback through eLRC -> LRC -> plain text fields.
        for (const elrcRaw of [data.elrcMultiPerson, data.elrc]) {
            if (typeof elrcRaw === 'string' && elrcRaw.trim()) {
                const parsedElrc = parseEnhancedLrc(elrcRaw);
                if (parsedElrc) {
                    return buildUnifiedLyrics({
                        source: 'paxsenix',
                        syncType: 'word',
                        lines: markInstrumentalGaps(splitBackgroundVocals(parsedElrc.lines)),
                        plainOverride: data.plain ?? null,
                        lrcOverride: data.lrc ?? null,
                        elrcOverride: data.elrc ?? null,
                        metadata: {
                            provider_id: appleId,
                            upstream_source: data.source ?? 'Apple Music',
                            track_name: query?.track ?? null,
                            artist_name: query?.artist ?? null,
                            album_name: query?.album ?? null,
                            duration_ms: data.metadata?.duration ?? query?.durationMs ?? null,
                            language: data.metadata?.language ?? null,
                            songwriters: data.metadata?.songwriters ?? [],
                            agents: metaAgents,
                        },
                    });
                }
            }
        }

        if (typeof data.lrc === 'string' && data.lrc.trim()) {
            const parsedLrc = parseLrc(data.lrc);
            if (parsedLrc.lines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'paxsenix',
                    syncType: parsedLrc.hasWordSync ? 'word' : 'line',
                    lines: splitBackgroundVocals(parsedLrc.lines),
                    plainOverride: data.plain ?? null,
                    lrcOverride: data.lrc,
                    metadata: {
                        provider_id: appleId,
                        upstream_source: data.source ?? 'Apple Music',
                        track_name: query?.track ?? null,
                        artist_name: query?.artist ?? null,
                        album_name: query?.album ?? null,
                        duration_ms: data.metadata?.duration ?? query?.durationMs ?? null,
                        language: data.metadata?.language ?? null,
                        songwriters: data.metadata?.songwriters ?? [],
                    },
                });
            }
        }

        if (typeof data.plain === 'string' && data.plain.trim()) {
            const plainLines = parsePlainLyrics(data.plain);
            if (plainLines.length > 0) {
                return buildUnifiedLyrics({
                    source: 'paxsenix',
                    syncType: 'unsynced',
                    lines: plainLines,
                    plainOverride: data.plain,
                    metadata: {
                        provider_id: appleId,
                        upstream_source: data.source ?? 'Apple Music',
                        track_name: query?.track ?? null,
                        artist_name: query?.artist ?? null,
                        album_name: query?.album ?? null,
                        duration_ms: data.metadata?.duration ?? query?.durationMs ?? null,
                        language: data.metadata?.language ?? null,
                    },
                });
            }
        }

        return null;
    } catch {
        return null;
    }
}

/* -------------------------------- Provider -------------------------------- */

/**
 * PaxSenix Apple Music lyrics proxy paired with keyless iTunes Search ID resolution.
 */
export const paxSenixProvider: LyricsProvider = {
    info: {
        id: 'paxsenix',
        name: 'PaxSenix (Apple Music)',
        description: 'Keyless iTunes Search lookup backed by PaxSenix Apple Music TTML and eLRC responses.',
        configured: true,
        supports_word_sync: true,
        supports_line_sync: true,
        supports_plain: true,
        supports_search: true,
        supports_get_by_id: true,
        requires_video_id: false,
    },

    async getLyrics(query: LyricsQuery): Promise<Lyrics | null> {
        const searchTerm = [simplifyTrackName(query.track), query.artist ? simplifyTrackName(query.artist) : '']
            .filter(Boolean)
            .join(' ');
        const candidates = await searchITunesCatalog(searchTerm, 10);
        if (candidates.length === 0) return null;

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
                candidateDurationMs: candidate.trackTimeMillis,
                queryTitle: query.track,
                queryArtist: query.artist,
                queryDurationMs: query.durationMs,
            });
            if (score > bestScore) {
                bestScore = score;
                bestTrack = candidate;
            }
        }

        if (!bestTrack?.trackId) return null;

        return fetchPaxSenixByAppleId(String(bestTrack.trackId), {
            track: bestTrack.trackName ?? query.track,
            artist: bestTrack.artistName ?? query.artist,
            album: bestTrack.collectionName ?? query.album,
            durationMs: bestTrack.trackTimeMillis ?? query.durationMs,
        });
    },

    async getById(id: string): Promise<Lyrics | null> {
        return fetchPaxSenixByAppleId(id.trim());
    },

    async search(query: LyricsSearchQuery): Promise<LyricsSearchItem[]> {
        const term = query.q ?? [query.track, query.artist].filter(Boolean).join(' ');
        const results = await searchITunesCatalog(term, Math.min(50, query.limit + query.offset + 1));

        return results
            .filter((item): item is ITunesTrack & { trackId: number; trackName: string } =>
                Boolean(item.trackId && item.trackName)
            )
            .map((item) => ({
                id: String(item.trackId),
                source: 'paxsenix',
                track_name: item.trackName,
                artist_name: item.artistName ?? '',
                album_name: item.collectionName ?? null,
                duration_ms: item.trackTimeMillis ?? null,
                instrumental: false,
                has_synced: true,
                has_word_sync: true,
                has_plain: true,
                preview: null,
            }));
    },
};
