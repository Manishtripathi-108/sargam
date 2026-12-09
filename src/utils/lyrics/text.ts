import type { LyricBackgroundLine, LyricLine, LyricSyllable, LyricWord } from '../../types/core/lyrics.model';

/* ------------------------------- Constants -------------------------------- */

/** Default silence in milliseconds required to insert an instrumental marker. */
export const MIN_INSTRUMENTAL_GAP_MS = 4_000;
/** Estimated final word duration in milliseconds when a lyric has no following timing cue. */
export const FINAL_WORD_TAIL_MS = 800;

const RTL_SCRIPT_REGEX = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u08A0-\u08FF]/;

/** Syllable or untimed whitespace/punctuation token merged into words by {@link mergeSyllablePiecesToWords}. */
export type TimedSyllablePiece = {
    text: string;
    /** Start time in milliseconds, or `null` for an untimed token. */
    startMs: number | null;
    /** End time in milliseconds, or `null` for an untimed token. */
    endMs: number | null;
};

/* ----------------------------- Timing & Script ---------------------------- */

/**
 * Checks for characters in the supported right-to-left script ranges.
 *
 * @example
 * detectRtl('שלום'); // true
 * detectRtl('Hello'); // false
 */
export function detectRtl(text: string): boolean {
    return RTL_SCRIPT_REGEX.test(text);
}

/**
 * Converts LRC fractional-second digits into milliseconds.
 * @param fraction - Digits after the decimal separator. Missing digits represent zero. Extra digits are truncated.
 *
 * @example
 * parseFractionalMs('25'); // 250
 */
export function parseFractionalMs(fraction: string | undefined): number {
    if (!fraction) return 0;
    if (fraction.length === 1) return Number.parseInt(fraction, 10) * 100;
    if (fraction.length === 2) return Number.parseInt(fraction, 10) * 10;
    return Number.parseInt(fraction.slice(0, 3), 10);
}

/**
 * Parses an LRC timestamp body (`mm:ss`, `mm:ss.xx`, `mm:ss.xxx`) into milliseconds.
 * @returns Milliseconds from the start of the track, or `null` for an unrecognized timestamp body.
 *
 * @example
 * parseLrcTimestampMs('01:23.45') // 83450
 */
export function parseLrcTimestampMs(timestamp: string): number | null {
    const match = timestamp.trim().match(/^(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?$/);
    if (!match) return null;

    const minutes = Number.parseInt(match[1], 10);
    const seconds = Number.parseInt(match[2], 10);
    const ms = parseFractionalMs(match[3]);
    return minutes * 60_000 + seconds * 1_000 + ms;
}

/**
 * Parses TTML clock expressions (`27.395`, `1:05.20`, `1:02:03.4`, `900ms`, `12s`) into milliseconds.
 * @returns Rounded milliseconds, or `null` for an empty, nonnumeric, or unsupported expression.
 *
 * @example
 * parseTtmlTimeMs('1:05.20') // 65200
 */
export function parseTtmlTimeMs(value: string | null | undefined): number | null {
    const raw = value?.trim();
    if (!raw) return null;

    if (raw.endsWith('ms')) {
        const ms = Number(raw.slice(0, -2));
        return Number.isFinite(ms) ? Math.round(ms) : null;
    }

    const stripped = raw.endsWith('s') ? raw.slice(0, -1) : raw;
    const parts = stripped.split(':').map((part) => Number(part));
    if (parts.some((n) => !Number.isFinite(n))) return null;

    if (parts.length === 1) return Math.round(parts[0] * 1_000);
    if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1_000);
    if (parts.length === 3) return Math.round((parts[0] * 3_600 + parts[1] * 60 + parts[2]) * 1_000);
    return null;
}

/**
 * Formats milliseconds as `[mm:ss.xx]` (standard LRC) or `<mm:ss.xxx>` (enhanced A2 eLRC).
 * @param ms - Finite time in milliseconds. Negative values are clamped to zero.
 * @param kind - Timestamp format, defaulting to standard LRC.
 *
 * @example
 * formatTimestamp(1259); // '[00:01.25]'
 * formatTimestamp(1259, 'elrc'); // '<00:01.259>'
 */
export function formatTimestamp(ms: number, kind: 'lrc' | 'elrc' = 'lrc'): string {
    const clamped = Math.max(0, Math.round(ms));
    const totalSeconds = Math.floor(clamped / 1_000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    if (kind === 'elrc') {
        const millis = clamped % 1_000;
        return `<${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}>`;
    }

    const centis = Math.floor((clamped % 1_000) / 10);
    return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

/* ----------------------------- Word & Line Shaping ------------------------ */

/**
 * Merges timed syllable pieces into word runs at whitespace boundaries while
 * retaining multi-syllable splits on `word.syllables`.
 *
 * @example
 * mergeSyllablePiecesToWords([
 *     { text: 'hel', startMs: 0, endMs: 100 },
 *     { text: 'lo', startMs: 100, endMs: 200 },
 * ])[0].text; // 'hello'
 */
export function mergeSyllablePiecesToWords(pieces: TimedSyllablePiece[]): LyricWord[] {
    const words: LyricWord[] = [];
    let currentSyllables: LyricSyllable[] = [];
    let buffer = '';
    let wordStart = 0;
    let wordEnd = 0;
    let timed = false;

    const flush = () => {
        const text = buffer.trim();
        buffer = '';
        if (text && timed) {
            words.push({
                text,
                start_ms: wordStart,
                end_ms: Math.max(wordStart, wordEnd),
                ...(currentSyllables.length > 1 ? { syllables: currentSyllables } : {}),
            });
        }
        currentSyllables = [];
        timed = false;
    };

    for (const piece of pieces) {
        if (piece.startMs === null || piece.endMs === null) {
            if (piece.text.trim() === '') {
                flush();
            } else if (timed) {
                buffer += piece.text;
            }
            continue;
        }

        const cleanPiece = piece.text.trim();
        if (!cleanPiece) continue;

        if (/^\s/.test(piece.text)) flush();
        if (!buffer) wordStart = piece.startMs;

        buffer += cleanPiece;
        wordEnd = piece.endMs;
        timed = true;
        currentSyllables.push({
            text: cleanPiece,
            start_ms: piece.startMs,
            end_ms: piece.endMs,
        });

        if (/\s$/.test(piece.text)) flush();
    }

    flush();
    return words;
}

function findBalancedTrailingBracketStart(text: string): number | null {
    if (!text.endsWith(')')) return null;

    let depth = 0;
    for (let i = text.length - 1; i >= 0; i--) {
        const ch = text[i];
        if (ch === ')') {
            depth++;
        } else if (ch === '(') {
            depth--;
            if (depth === 0) {
                return i > 0 ? i : null;
            }
        }
    }

    return null;
}

function indexOfWordAtOffset(words: readonly LyricWord[], offset: number): number | null {
    let cursor = 0;
    for (let i = 0; i < words.length; i++) {
        if (cursor === offset) return i;
        if (cursor > offset) return null;
        cursor += words[i].text.length + 1;
    }
    return null;
}

/**
 * Separates trailing parenthetical backing vocals when the line has no existing backing track.
 * For word-timed lines, the split must align with a word boundary to preserve timing.
 *
 * @example
 * splitBackgroundVocals([{ text: 'Hey (ooh)' }])[0].background?.text; // '(ooh)'
 */
export function splitBackgroundVocals(lines: readonly LyricLine[]): LyricLine[] {
    return lines.map((line) => {
        if (line.background || line.is_instrumental || !line.text) return line;

        const open = findBalancedTrailingBracketStart(line.text);
        if (open === null) return line;

        const lead = line.text.slice(0, open).trimEnd();
        const backingText = line.text.slice(open).trim();
        if (!lead || !/[\p{L}\p{N}]/u.test(backingText)) return line;

        if (!line.words || line.words.length === 0) {
            const background: LyricBackgroundLine = {
                text: backingText,
                ...(line.start_ms !== undefined ? { start_ms: line.start_ms } : {}),
                ...(line.end_ms !== undefined ? { end_ms: line.end_ms } : {}),
            };
            return { ...line, text: lead, background };
        }

        const splitIdx = indexOfWordAtOffset(line.words, open);
        if (splitIdx === null || splitIdx <= 0) return line;

        const leadWords = line.words.slice(0, splitIdx);
        const backingWords = line.words.slice(splitIdx);
        return {
            ...line,
            text: lead,
            words: leadWords,
            background: {
                text: backingText,
                start_ms: backingWords[0].start_ms,
                end_ms: backingWords[backingWords.length - 1].end_ms,
                words: backingWords,
            },
        };
    });
}

function lineEffectiveEndMs(line: LyricLine): number | undefined {
    const bgEnd = line.background?.end_ms;
    const leadEnd = line.words && line.words.length > 0 ? line.words[line.words.length - 1].end_ms : line.end_ms;

    if (leadEnd === undefined) return bgEnd;
    if (bgEnd === undefined) return leadEnd;
    return Math.max(leadEnd, bgEnd);
}

/**
 * Inserts instrumental break markers (`is_instrumental: true`, `text: ''`) for long
 * intro lead-ins or verified silences between lines with known end timings.
 * @param lines - Lyric lines in playback order.
 * @param minGapMs - Minimum silence to mark, in milliseconds.
 *
 * @example
 * markInstrumentalGaps([{ text: 'Hello', start_ms: 5000 }])[0].end_ms; // 5000
 */
export function markInstrumentalGaps(lines: readonly LyricLine[], minGapMs = MIN_INSTRUMENTAL_GAP_MS): LyricLine[] {
    if (lines.length === 0) return [];

    const out: LyricLine[] = [];
    const first = lines[0];
    if (!first.is_instrumental && first.start_ms !== undefined && first.start_ms >= minGapMs) {
        out.push({ text: '', start_ms: 0, end_ms: first.start_ms, is_instrumental: true });
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        out.push(line);

        if (i + 1 >= lines.length) continue;
        const next = lines[i + 1];
        const endMs = lineEffectiveEndMs(line);
        if (endMs === undefined || line.start_ms === undefined || next.start_ms === undefined) continue;

        const silence = next.start_ms - endMs;
        if (silence >= minGapMs && endMs > line.start_ms) {
            out.push({ text: '', start_ms: endMs, end_ms: next.start_ms, is_instrumental: true });
        }
    }

    return out;
}
