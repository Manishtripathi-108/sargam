import { env } from '../../config/env';
import type {
    LyricBackgroundLine,
    LyricLine,
    Lyrics,
    LyricsAgent,
    LyricsSection,
    LyricsSyncType,
} from '../../types/core/lyrics.model';
import {
    buildUnifiedLyrics,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    parseTtmlTimeMs,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from '../../utils/lyrics.utils';
import { createLyricsHttpClient } from './lyrics.http';
import type { LyricsProvider, LyricsQuery } from './lyrics.types';

/* ------------------------------- Constants -------------------------------- */

const DEFAULT_LYRICS_PLUS_MIRRORS: readonly string[] = [
    'https://lyricsplus.binimum.org',
    'https://lyricsplus.prjktla.workers.dev',
    'https://lyricsplus.atomix.one',
    'https://lyricsplus.prjktla.my.id',
    'https://lyricsplus-seven.vercel.app',
    'https://lyrics-plus-backend.vercel.app',
];

const KPOE_SOURCE_ORDER = 'apple,lyricsplus,musixmatch,spotify,musixmatch-word';

let lastHealthyMirror: string | null = null;
const client = createLyricsHttpClient();

/* --------------------------------- Types ---------------------------------- */

type KpoeSyllable = {
    time?: number;
    duration?: number;
    text?: string;
    isBackground?: boolean;
};

type KpoeLine = {
    time?: number;
    duration?: number;
    text?: string;
    syllabus?: KpoeSyllable[];
    element?: { key?: string; singer?: string; songPartIndex?: number };
    transliteration?: { text?: string };
};

type KpoeResponse = {
    type?: string;
    metadata?: {
        source?: string;
        title?: string;
        artist?: string;
        album?: string;
        songWriters?: string[];
        agents?: Record<string, { type?: string; name?: string }>;
        songParts?: Array<{ name?: string; time?: number; duration?: number; divIndex?: number }>;
        language?: string;
        totalDuration?: string;
    };
    lyrics?: KpoeLine[];
};

/* -------------------------------- Helpers --------------------------------- */

function getMirrors(): string[] {
    const configured = env.LYRICS_PLUS_MIRRORS
        ? env.LYRICS_PLUS_MIRRORS.split(',')
              .map((m) => m.trim().replace(/\/$/, ''))
              .filter(Boolean)
        : [...DEFAULT_LYRICS_PLUS_MIRRORS];

    if (lastHealthyMirror && configured.includes(lastHealthyMirror)) {
        return [lastHealthyMirror, ...configured.filter((m) => m !== lastHealthyMirror)];
    }
    return configured;
}

function parseKpoeResponse(data: KpoeResponse, query: LyricsQuery): Lyrics | null {
    if (!Array.isArray(data.lyrics) || data.lyrics.length === 0) return null;

    const sections: LyricsSection[] = (data.metadata?.songParts ?? [])
        .filter((part): part is { name: string; time: number; duration?: number } => Boolean(part.name))
        .map((part) => {
            const startMs = Math.round(part.time ?? 0);
            const durMs = Math.round(part.duration ?? 0);
            return { name: part.name, start_ms: startMs, end_ms: startMs + durMs };
        });

    const agents: LyricsAgent[] = Object.entries(data.metadata?.agents ?? {}).map(([id, agent]) => ({
        id,
        type: agent.type ?? 'person',
        name: agent.name || null,
    }));

    let hasWords = false;
    let hasSyllables = false;
    let hasTranslit = false;
    const rawLines: LyricLine[] = [];

    for (const row of data.lyrics) {
        if (typeof row.time !== 'number') continue;

        const leadPieces: TimedSyllablePiece[] = [];
        const bgPieces: TimedSyllablePiece[] = [];

        for (const syl of row.syllabus ?? []) {
            if (typeof syl.time !== 'number' || typeof syl.text !== 'string' || !syl.text.trim()) continue;
            const piece: TimedSyllablePiece = {
                text: syl.text,
                startMs: Math.round(syl.time),
                endMs: Math.round(syl.time + (syl.duration ?? 0)),
            };
            (syl.isBackground ? bgPieces : leadPieces).push(piece);
        }

        const leadWords = mergeSyllablePiecesToWords(leadPieces);
        const bgWords = mergeSyllablePiecesToWords(bgPieces);
        const transliteration = row.transliteration?.text?.trim() || null;
        if (transliteration) hasTranslit = true;

        const songPartIdx = row.element?.songPartIndex;
        const section =
            typeof songPartIdx === 'number' && songPartIdx >= 0 && songPartIdx < sections.length
                ? sections[songPartIdx].name
                : null;

        if (leadWords.length > 0) {
            hasWords = true;
            if (leadWords.some((w) => (w.syllables?.length ?? 0) > 1)) hasSyllables = true;

            const startMs = Math.min(Math.round(row.time), leadWords[0].start_ms);
            const rowEndMs =
                typeof row.duration === 'number' && row.duration > 0 ? Math.round(row.time + row.duration) : null;
            const lastWordEnd = leadWords[leadWords.length - 1].end_ms;
            const background: LyricBackgroundLine | null =
                bgWords.length > 0
                    ? {
                          text: bgWords.map((w) => w.text).join(' '),
                          start_ms: bgWords[0].start_ms,
                          end_ms: bgWords[bgWords.length - 1].end_ms,
                          words: bgWords,
                      }
                    : null;

            rawLines.push({
                text: leadWords.map((w) => w.text).join(' '),
                start_ms: startMs,
                end_ms: rowEndMs !== null && rowEndMs > lastWordEnd ? rowEndMs : lastWordEnd,
                singer: row.element?.singer ?? null,
                section,
                words: leadWords,
                background,
                transliteration,
            });
            continue;
        }

        const plainLineText = row.text?.trim() ?? '';
        if (!plainLineText) continue;

        const endMs = typeof row.duration === 'number' && row.duration > 0 ? Math.round(row.time + row.duration) : null;
        rawLines.push({
            text: plainLineText,
            start_ms: Math.round(row.time),
            end_ms: endMs,
            singer: row.element?.singer ?? null,
            section,
            transliteration,
        });
    }

    if (rawLines.length === 0) return null;

    rawLines.sort((a, b) => (a.start_ms ?? 0) - (b.start_ms ?? 0));
    const lines = markInstrumentalGaps(splitBackgroundVocals(rawLines));

    const isWordMode = (data.type ?? '').toLowerCase() === 'word';
    const syncType: LyricsSyncType = hasSyllables || (hasWords && isWordMode) ? 'syllable' : hasWords ? 'word' : 'line';

    return buildUnifiedLyrics({
        source: 'lyricsplus',
        syncType,
        lines,
        metadata: {
            upstream_source: data.metadata?.source ?? 'LyricsPlus',
            track_name: data.metadata?.title ?? query.track,
            artist_name: data.metadata?.artist ?? query.artist ?? null,
            album_name: data.metadata?.album ?? query.album ?? null,
            duration_ms: parseTtmlTimeMs(data.metadata?.totalDuration) ?? query.durationMs ?? null,
            language: data.metadata?.language ?? null,
            songwriters: data.metadata?.songWriters ?? [],
            agents,
            sections,
            has_transliteration: hasTranslit,
        },
    });
}

async function fetchFromMirror(mirror: string, query: LyricsQuery): Promise<Lyrics> {
    const durationSec = query.durationMs && query.durationMs > 0 ? Math.round(query.durationMs / 1_000) : undefined;
    const params: Record<string, string> = {
        title: query.track,
        source: KPOE_SOURCE_ORDER,
    };
    if (query.artist) params.artist = query.artist;
    if (query.album) params.album = query.album;
    if (durationSec && durationSec > 0) params.duration = String(durationSec);

    const res = await client.get<KpoeResponse>(`${mirror}/v2/lyrics/get`, { params });
    const parsed = parseKpoeResponse(res.data, query);
    if (!parsed) {
        throw new Error(`No usable lyrics from mirror ${mirror}`);
    }

    lastHealthyMirror = mirror;
    return parsed;
}

/* -------------------------------- Provider -------------------------------- */

/**
 * LyricsPlus (YouLy+/KPoe) multi-mirror adapter aggregating Apple Music, Musixmatch,
 * and LyricsPlus backends with syllable timings, song sections, and transliterations.
 */
export const lyricsPlusProvider: LyricsProvider = {
    info: {
        id: 'lyricsplus',
        name: 'LyricsPlus',
        description: 'Multi-mirror YouLy+/KPoe lyrics aggregator with syllable sync, song parts, and transliterations.',
        configured: true,
        supports_word_sync: true,
        supports_line_sync: true,
        supports_plain: true,
        supports_search: false,
        supports_get_by_id: false,
        requires_video_id: false,
    },

    async getLyrics(query: LyricsQuery): Promise<Lyrics | null> {
        const mirrors = getMirrors();
        if (mirrors.length === 0) return null;

        try {
            return await Promise.any(mirrors.map((mirror) => fetchFromMirror(mirror, query)));
        } catch {
            return null;
        }
    },
};
