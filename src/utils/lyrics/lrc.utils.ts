import type { LyricsLine, LyricsPayload, LyricsSpan, LyricsSyncLevel } from '../../types/core/lyrics.model';
import { elrcInlineSyncLevelEnum } from '../../validators/lyrics.validators';
import { getLyricsSpanLayers, orderedLyricsLevels } from './timing.utils';

const ELRC_PREFERENCE = [...elrcInlineSyncLevelEnum.options].reverse();

function timestamp(ms: number, precision: 2 | 3): string {
    const scale = 10 ** precision;
    const ticks = Math.round(ms / (1000 / scale));
    const minutes = Math.floor(ticks / (60 * scale));
    const seconds = Math.floor(ticks / scale) % 60;
    const paddedMinutes = String(minutes).padStart(2, '0');
    const paddedSeconds = String(seconds).padStart(2, '0');
    const fraction = String(ticks % scale).padStart(precision, '0');
    return `${paddedMinutes}:${paddedSeconds}.${fraction}`;
}

function inlineLayerFits(text: string, start: number, spans: readonly LyricsSpan[]): boolean {
    let offset = 0;
    let earliestTime = start;
    for (const span of spans) {
        const { start_ms: spanStart, end_ms: spanEnd } = span.timing;
        if (span.text_start < offset || spanStart === undefined || spanStart < earliestTime) return false;
        // An A2 timestamp applies to following text. Every non-whitespace run must have a known start.
        if (text.slice(offset, span.text_start).trim()) return false;
        offset = span.text_end;
        earliestTime = spanEnd ?? spanStart;
    }
    return !text.slice(offset).trim();
}

function pickInlineLayer(line: LyricsLine, start: number, requested?: LyricsSyncLevel) {
    if (!line.spans?.length) return undefined;
    const layers = getLyricsSpanLayers(line.spans);
    for (const level of ELRC_PREFERENCE) {
        if (requested && level !== requested) continue;
        const spans = layers.get(level);
        if (spans && inlineLayerFits(line.text, start, spans)) return spans;
    }
    return undefined;
}

function renderInline(text: string, spans: readonly LyricsSpan[]): string {
    let content = '';
    let offset = 0;
    for (const [index, span] of spans.entries()) {
        const start = span.timing.start_ms;
        if (start === undefined) continue;
        content +=
            text.slice(offset, span.text_start) +
            '<' +
            timestamp(start, 3) +
            '>' +
            text.slice(span.text_start, span.text_end);
        // Keep a distinct end before a gap. Contiguous words share a single boundary.
        const end = span.timing.end_ms;
        const next = spans[index + 1]?.timing.start_ms;
        if (end !== undefined && (next === undefined || end < next)) content += '<' + timestamp(end, 3) + '>';
        offset = span.text_end;
    }
    return content + text.slice(offset);
}

/** Render LRC or A2 enhanced LRC using only explicit source timestamps. */
export function renderLrc(
    lines: readonly LyricsLine[],
    format: 'lrc' | 'elrc',
    requested?: LyricsSyncLevel
): LyricsPayload | null {
    const enhanced = format === 'elrc';
    const levels = new Set<LyricsSyncLevel>(['line']);
    const rows: { text: string; start: number; spans?: readonly LyricsSpan[] }[] = [];
    for (const line of lines) {
        const start = line.timing?.start_ms;
        if (start === undefined && !line.text.trim()) continue;
        if (start === undefined || /[\r\n]|\[\d+:[0-5]\d(?:\.\d+)?\]/u.test(line.text)) return null;
        if (enhanced && /<\d+:[0-5]\d(?:\.\d+)?>/u.test(line.text)) return null;
        const spans = enhanced ? pickInlineLayer(line, start, requested) : undefined;
        if (spans) levels.add(spans[0].level);
        rows.push({ text: line.text, start, spans });
    }

    if (rows.length === 0 || (enhanced && levels.size === 1)) return null;
    return {
        format,
        sync_levels: orderedLyricsLevels(levels),
        content: rows
            .sort((a, b) => a.start - b.start)
            .map(
                ({ text, start, spans }) =>
                    '[' + timestamp(start, enhanced ? 3 : 2) + ']' + (spans ? renderInline(text, spans) : text)
            )
            .join('\n'),
    };
}
