import type { LyricsLine, LyricsSpan } from '../../../types/core/lyrics.model';
import { AppError } from '../../../utils/error.utils';
import { lyricsfileSchema, type Lyricsfile, type TimedLine } from './lrclib.response';
import { parseDocument, visit } from 'yaml';

/** Only absent files and unsupported versions allow fallback. Corrupt native data is an upstream error. */
export function parseLyricsfile(raw?: string | null): Lyricsfile | undefined {
    if (!raw) return undefined;
    if (raw.length > 1_000_000) throw new AppError('LRCLIB Lyricsfile exceeds size limit', 502);
    try {
        const yaml = parseDocument(raw, { prettyErrors: false, resolveKnownTags: false });
        if (yaml.errors.length || yaml.warnings.length) throw new AppError('Invalid LRCLIB Lyricsfile', 502);
        const version = yaml.get('version');
        if (typeof version === 'string' && version !== '1.0') return undefined;
        visit(yaml, {
            Value(_, node, path) {
                if (path.length > 16 || node.tag) throw new AppError('Invalid LRCLIB Lyricsfile structure', 502);
            },
        });
        const data: unknown = yaml.toJS({ maxAliasCount: 0 });
        return lyricsfileSchema.parse(data);
    } catch (error) {
        // A corrupt or deeply nested YAML document must never leak parser messages or lyric text.
        if (error instanceof AppError) throw error;
        throw new AppError('Invalid LRCLIB Lyricsfile', 502);
    }
}

/** Keep aligned spans even on a partial line. Only complete coverage with known ends can close the line. */
export function parseTimedLine({ text, words, start_ms, end_ms }: TimedLine): LyricsLine {
    const line: LyricsLine = { text, timing: { start_ms, end_ms: end_ms ?? undefined } };
    if (!words?.length) return line;

    const spans: LyricsSpan[] = [];
    let offset = 0;
    let complete = true;
    let latestEnd = 0;
    for (const word of words) {
        const start = word.text ? text.indexOf(word.text, offset) : -1;
        if (start < 0) {
            complete = false;
            continue;
        }
        if (start > offset && text.slice(offset, start).trim()) {
            complete = false;
            // After a gap the same word may refer to multiple positions. Do not guess which one.
            if (text.indexOf(word.text, start + 1) !== -1) continue;
        }
        offset = start + word.text.length;
        spans.push({
            level: 'word',
            text_start: start,
            text_end: offset,
            timing: { start_ms: word.start_ms, end_ms: word.end_ms ?? undefined },
        });
        if (word.end_ms == null) complete = false;
        else latestEnd = Math.max(latestEnd, word.end_ms);
    }
    if (spans.length) line.spans = spans;
    if (end_ms == null && complete && !text.slice(offset).trim() && latestEnd > start_ms) {
        line.timing = { start_ms, end_ms: latestEnd };
    }
    return line;
}

/** Decode the line-only fallback. Repeated timestamps share text and timed blanks mark pauses. */
export function parseLrc(raw: string): LyricsLine[] {
    const lines: LyricsLine[] = [];
    const stamp = /\[(\d+):([0-5]\d)(?:[.:](\d{1,3}))?\]/y;
    for (const row of raw.split(/\r?\n/u)) {
        stamp.lastIndex = 0;
        const starts: number[] = [];
        let offset = 0;
        for (let match = stamp.exec(row); match; match = stamp.exec(row)) {
            const [, minutes, seconds, fraction = ''] = match;
            starts.push(Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(fraction.padEnd(3, '0')));
            offset = stamp.lastIndex;
        }
        const text = row.slice(offset).trimStart();
        for (const start_ms of starts) lines.push({ text, timing: { start_ms } });
    }
    return lines.sort((a, b) => (a.timing?.start_ms ?? 0) - (b.timing?.start_ms ?? 0));
}
