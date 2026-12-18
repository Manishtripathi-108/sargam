import type { LyricsLine, LyricsSpan } from '../../../types/core/lyrics.model';
import { AppError } from '../../../utils/error.utils';
import { lyricsfileSchema, type Lyricsfile, type TimedLine } from './lrclib.response';
import { parseDocument, visit } from 'yaml';

/** Read a single bounded Lyricsfile. Ignore unsupported files when another representation is available. */
export function parseLyricsfile(raw?: string | null): Lyricsfile | undefined {
    if (!raw || raw.length > 1_000_000) return undefined;
    try {
        const yaml = parseDocument(raw, { prettyErrors: false, resolveKnownTags: false });
        if (yaml.errors.length || yaml.warnings.length) return undefined;
        visit(yaml, {
            Value(_, node, path) {
                if (path.length > 16 || node.tag) throw new AppError('Invalid LRCLIB Lyricsfile structure', 502);
            },
        });
        const data: unknown = yaml.toJS({ maxAliasCount: 0 });
        return lyricsfileSchema.safeParse(data).data;
    } catch (error) {
        // A corrupt or deeply nested YAML document must never leak parser messages or lyric text.
        if (error instanceof AppError) throw error;
        throw new AppError('Invalid LRCLIB Lyricsfile', 502);
    }
}

/** Match word text in order. Only intervening whitespace may be absent from the timed tokens. */
function wordSpans({ text, words }: TimedLine): LyricsSpan[] | undefined {
    if (!words?.length) return undefined;
    const spans: LyricsSpan[] = [];
    let offset = 0;
    for (const word of words) {
        if (!word.text) continue;
        if (!text.startsWith(word.text, offset)) {
            while (offset < text.length && /\s/u.test(text[offset])) offset++;
            if (!text.startsWith(word.text, offset)) return undefined;
        }
        const end = offset + word.text.length;
        spans.push({
            level: 'word',
            text_start: offset,
            text_end: end,
            timing: { start_ms: word.start_ms, end_ms: word.end_ms ?? undefined },
        });
        offset = end;
    }
    return spans.length && !text.slice(offset).trim() ? spans : undefined;
}

/** Retain line and word bounds independently. Complete word coverage can supply a missing line end. */
export function parseTimedLine(line: TimedLine): LyricsLine {
    const spans = wordSpans(line);
    let end = line.end_ms ?? undefined;
    if (end === undefined && spans) {
        let latest = 0;
        for (const span of spans) {
            if (span.timing.end_ms === undefined) {
                latest = 0;
                break;
            }
            latest = Math.max(latest, span.timing.end_ms);
        }
        if (latest > line.start_ms) end = latest;
    }
    return {
        text: line.text,
        timing: { start_ms: line.start_ms, end_ms: end },
        spans,
    };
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
