import type { LyricLine, LyricWord } from '../../types/core/lyrics.model';
import { decodeTextEntities } from '../common.utils';
import {
    FINAL_WORD_TAIL_MS,
    MIN_INSTRUMENTAL_GAP_MS,
    markInstrumentalGaps,
    mergeSyllablePiecesToWords,
    parseFractionalMs,
    splitBackgroundVocals,
    type TimedSyllablePiece,
} from './text';

/* --------------------------------- Types ---------------------------------- */

/** Timed lines and recognized track tags extracted from LRC or enhanced LRC text. */
export interface ParsedLrcResult {
    lines: LyricLine[];
    hasWordSync: boolean;
    tags: {
        title?: string;
        artist?: string;
        album?: string;
    };
}

type WordRun = { startMs: number; text: string };
type RawLrcLibFileWord = { text: string; startMs: number; endMs: number };
type RawLrcLibFileLine = { text: string; startMs: number; endMs: number; words: RawLrcLibFileWord[] };

/* ------------------------------- Constants -------------------------------- */

const LRC_TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META_TAG_REGEX = /^\[([a-z]+):([^\]]*)\]$/i;
const ELRC_WORD_REGEX = /<(\d{1,3}):(\d{2})[.:](\d{2,3})>/g;

/* ----------------------------- LRC & eLRC Helpers ------------------------- */

function parseWordRunsFromBody(body: string): WordRun[] {
    ELRC_WORD_REGEX.lastIndex = 0;
    const marks = Array.from(body.matchAll(ELRC_WORD_REGEX));
    if (marks.length === 0) return [];

    const runs: WordRun[] = [];
    for (let i = 0; i < marks.length; i++) {
        const mark = marks[i];
        const startMs =
            Number.parseInt(mark[1], 10) * 60_000 + Number.parseInt(mark[2], 10) * 1_000 + parseFractionalMs(mark[3]);
        const endIndex = i + 1 < marks.length ? (marks[i + 1].index ?? body.length) : body.length;
        const rawSlice = body.slice((mark.index ?? 0) + mark[0].length, endIndex);
        runs.push({ startMs, text: decodeTextEntities(rawSlice) });
    }

    return runs;
}

function finalizeWordRuns(runs: WordRun[], fallbackLineEndMs?: number): LyricWord[] {
    if (runs.length === 0) return [];

    const words: LyricWord[] = [];
    for (let i = 0; i < runs.length; i++) {
        const token = runs[i].text.trim();
        if (!token) continue;

        const nextStart = i + 1 < runs.length ? runs[i + 1].startMs : undefined;
        const endMs = nextStart ?? fallbackLineEndMs ?? runs[i].startMs + FINAL_WORD_TAIL_MS;
        words.push({
            text: token,
            start_ms: runs[i].startMs,
            end_ms: Math.max(runs[i].startMs, endMs),
        });
    }

    return words;
}

function splitSingerPrefix(text: string): { singer?: string; cleanText: string } {
    const match = text.match(/^(v\d+):\s*(.*)$/i);
    if (!match) return { cleanText: text };
    return { singer: match[1], cleanText: match[2] };
}

/* ----------------------------- LRC & eLRC Parsers ------------------------- */

/**
 * Parses line-timed LRC with optional A2 word timestamps and backing vocals.
 * Recognizes title, artist, and album tags and expands lines with multiple timestamps.
 * @returns Parsed lines and tags. Without usable timestamps, `lines` is empty.
 *
 * @example
 * parseLrc('[00:01.00]Hello').lines[0].start_ms; // 1000
 */
export function parseLrc(rawLrc: string): ParsedLrcResult {
    const tags: ParsedLrcResult['tags'] = {};
    const rawEntries: Array<{
        startMs: number;
        text: string;
        runs: WordRun[];
        singer?: string;
        isBgLine: boolean;
    }> = [];

    for (const rawLine of rawLrc.split('\n')) {
        const trimmed = rawLine.replace(/\r$/, '').trim();
        if (!trimmed) continue;

        if (trimmed.startsWith('[bg:') && trimmed.endsWith(']')) {
            const inner = trimmed.slice(4, -1).trim();
            const runs = parseWordRunsFromBody(inner);
            const clean = decodeTextEntities(inner.replace(ELRC_WORD_REGEX, '')).trim();
            if (clean) {
                rawEntries.push({
                    startMs: runs[0]?.startMs ?? 0,
                    text: clean,
                    runs,
                    isBgLine: true,
                });
            }
            continue;
        }

        const metaMatch = trimmed.match(LRC_META_TAG_REGEX);
        if (metaMatch && !/^\d/.test(metaMatch[1])) {
            const tagName = metaMatch[1].toLowerCase();
            const tagVal = decodeTextEntities(metaMatch[2].trim());
            if (tagName === 'ti' && tagVal) tags.title = tagVal;
            else if (tagName === 'ar' && tagVal) tags.artist = tagVal;
            else if (tagName === 'al' && tagVal) tags.album = tagVal;
            continue;
        }

        LRC_TIMESTAMP_REGEX.lastIndex = 0;
        const stamps = Array.from(trimmed.matchAll(LRC_TIMESTAMP_REGEX));
        if (stamps.length === 0) continue;

        const lastStamp = stamps[stamps.length - 1];
        const body = trimmed.slice((lastStamp.index ?? 0) + lastStamp[0].length);
        const { singer, cleanText } = splitSingerPrefix(body);
        const runs = parseWordRunsFromBody(cleanText);
        const text = decodeTextEntities(cleanText.replace(ELRC_WORD_REGEX, '')).trim();

        for (const stamp of stamps) {
            const startMs =
                Number.parseInt(stamp[1], 10) * 60_000 +
                Number.parseInt(stamp[2], 10) * 1_000 +
                parseFractionalMs(stamp[3]);
            rawEntries.push({ startMs, text, runs, singer, isBgLine: false });
        }
    }

    const leadEntries = rawEntries.filter((e) => !e.isBgLine).sort((a, b) => a.startMs - b.startMs);
    const parsedLines: LyricLine[] = [];
    let hasWordSync = false;

    for (let i = 0; i < leadEntries.length; i++) {
        const entry = leadEntries[i];
        const nextEntry = i + 1 < leadEntries.length ? leadEntries[i + 1] : undefined;

        if (!entry.text) {
            const silence = nextEntry ? nextEntry.startMs - entry.startMs : MIN_INSTRUMENTAL_GAP_MS;
            if (!nextEntry || silence >= MIN_INSTRUMENTAL_GAP_MS) {
                parsedLines.push({
                    text: '',
                    start_ms: entry.startMs,
                    ...(nextEntry ? { end_ms: nextEntry.startMs } : {}),
                    is_instrumental: true,
                });
            }
            continue;
        }

        const words = finalizeWordRuns(entry.runs, nextEntry?.startMs);
        if (words.length > 0) hasWordSync = true;

        parsedLines.push({
            text: words.length > 0 ? words.map((w) => w.text).join(' ') : entry.text,
            start_ms: words.length > 0 ? Math.min(entry.startMs, words[0].start_ms) : entry.startMs,
            ...(words.length > 0 ? { end_ms: words[words.length - 1].end_ms, words } : {}),
            ...(entry.singer ? { singer: entry.singer } : {}),
        });
    }

    // Attach standalone `[bg: ...]` lines onto the preceding active lead line.
    const bgEntries = rawEntries.filter((e) => e.isBgLine);
    for (const bg of bgEntries) {
        const owner =
            [...parsedLines]
                .reverse()
                .find((line) => !line.is_instrumental && !line.background && (line.start_ms ?? 0) <= bg.startMs) ??
            parsedLines.find((line) => !line.is_instrumental && !line.background);
        if (!owner) continue;

        const words = finalizeWordRuns(bg.runs);
        const startMs = words[0]?.start_ms ?? owner.start_ms;
        const endMs = words.length > 0 ? words[words.length - 1].end_ms : owner.end_ms;
        owner.background = {
            text: words.length > 0 ? words.map((w) => w.text).join(' ') : bg.text,
            ...(startMs !== undefined ? { start_ms: startMs } : {}),
            ...(endMs !== undefined ? { end_ms: endMs } : {}),
            ...(words.length > 0 ? { words } : {}),
        };
    }

    const withIntro =
        parsedLines.length > 0 &&
        !parsedLines[0].is_instrumental &&
        parsedLines[0].start_ms !== undefined &&
        parsedLines[0].start_ms >= MIN_INSTRUMENTAL_GAP_MS
            ? [{ text: '', start_ms: 0, end_ms: parsedLines[0].start_ms, is_instrumental: true }, ...parsedLines]
            : parsedLines;

    return { lines: withIntro, hasWordSync, tags };
}

/**
 * Parses line-timed A2 enhanced LRC and requires at least one usable word timing.
 * @returns Parsed timed lines, or `null` if the input provides no word-timed lyrics.
 *
 * @example
 * parseEnhancedLrc('[00:01.00]<00:01.000>Hello<00:01.500>')?.hasWordSync; // true
 */
export function parseEnhancedLrc(rawElrc: string): ParsedLrcResult | null {
    const parsed = parseLrc(rawElrc);
    return parsed.hasWordSync && parsed.lines.length > 0 ? parsed : null;
}

/* ------------------------------- Plain Parser ----------------------------- */

/**
 * Converts plain lyrics or simple HTML-formatted lyrics into untimed, nonempty lines.
 *
 * @example
 * parsePlainLyrics('Hello<br>world'); // [{ text: 'Hello' }, { text: 'world' }]
 */
export function parsePlainLyrics(plainText: string): LyricLine[] {
    const lines = decodeTextEntities(plainText)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<[^>]+>/g, '')
        .split('\n')
        .map((line) => line.trim());

    while (lines.length > 0 && lines[0] === '') lines.shift();
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

    return lines.filter((line) => line.length > 0).map((text) => ({ text }));
}

/* ------------------------- LRCLIB v1 YAML Parser -------------------------- */

function unquoteYamlScalar(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.length >= 2) {
        const quote = trimmed[0];
        if ((quote === '"' || quote === "'") && trimmed[trimmed.length - 1] === quote) {
            return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
        }
    }
    return trimmed;
}

/**
 * Reads the line and word timing sections of an LRCLIB v1 YAML `lyricsfile` payload.
 * @returns Timed lines with optional duration in milliseconds and a syllable flag, or `null` if no lines were parsed.
 *
 * @example
 * parseLrcLibFile('lines:\n- text: Hello\n  start_ms: 1000')?.lines[0].start_ms; // 1000
 */
export function parseLrcLibFile(lyricsfile: string): {
    lines: LyricLine[];
    durationMs?: number;
    syllableSynced: boolean;
} | null {
    if (!lyricsfile || !lyricsfile.includes('lines:')) return null;

    let durationMs: number | undefined;
    const rawLines: RawLrcLibFileLine[] = [];
    let currentLine: RawLrcLibFileLine | null = null;
    let currentWord: RawLrcLibFileWord | null = null;
    let inLines = false;
    let inWords = false;

    const flushWord = () => {
        if (currentWord && currentLine && currentWord.text) {
            currentLine.words.push(currentWord);
        }
        currentWord = null;
    };

    const flushLine = () => {
        flushWord();
        if (currentLine) {
            rawLines.push(currentLine);
        }
        currentLine = null;
    };

    for (const rawRow of lyricsfile.split('\n')) {
        const line = rawRow.replace(/\r$/, '');
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (trimmed === 'lines:') {
            inLines = true;
            inWords = false;
            continue;
        }

        if (!inLines) {
            if (trimmed.startsWith('duration_ms:')) {
                const dur = Number(trimmed.slice('duration_ms:'.length).trim());
                if (Number.isFinite(dur) && dur > 0) durationMs = Math.round(dur);
            }
            continue;
        }

        if (line.startsWith('- text:')) {
            flushLine();
            inWords = false;
            currentLine = {
                text: unquoteYamlScalar(line.slice('- text:'.length)),
                startMs: 0,
                endMs: 0,
                words: [],
            };
            continue;
        }

        if (!currentLine) continue;

        if (trimmed === 'words:') {
            inWords = true;
            continue;
        }

        if (inWords) {
            if (trimmed.startsWith('- text:')) {
                flushWord();
                currentWord = {
                    text: unquoteYamlScalar(trimmed.slice('- text:'.length)),
                    startMs: 0,
                    endMs: 0,
                };
            } else if (currentWord && trimmed.startsWith('start_ms:')) {
                currentWord.startMs = Number(trimmed.slice('start_ms:'.length).trim()) || 0;
            } else if (currentWord && trimmed.startsWith('end_ms:')) {
                currentWord.endMs = Number(trimmed.slice('end_ms:'.length).trim()) || currentWord.startMs;
            }
            continue;
        }

        if (trimmed.startsWith('start_ms:')) {
            currentLine.startMs = Number(trimmed.slice('start_ms:'.length).trim()) || 0;
        } else if (trimmed.startsWith('end_ms:')) {
            currentLine.endMs = Number(trimmed.slice('end_ms:'.length).trim()) || currentLine.startMs;
        }
    }

    flushLine();
    if (rawLines.length === 0) return null;

    let syllableSynced = false;
    const lines: LyricLine[] = rawLines.map((rl) => {
        const pieces: TimedSyllablePiece[] = rl.words.map((w) => ({
            text: w.text,
            startMs: w.startMs,
            endMs: w.endMs,
        }));
        const words = mergeSyllablePiecesToWords(pieces);
        if (words.some((w) => (w.syllables?.length ?? 0) > 1)) {
            syllableSynced = true;
        }

        return {
            text: rl.text.trim() || words.map((w) => w.text).join(' '),
            start_ms: rl.startMs,
            ...(rl.endMs > rl.startMs ? { end_ms: rl.endMs } : {}),
            ...(words.length > 0 ? { words } : {}),
        };
    });

    return {
        lines: markInstrumentalGaps(splitBackgroundVocals(lines)),
        ...(durationMs !== undefined ? { durationMs } : {}),
        syllableSynced,
    };
}
