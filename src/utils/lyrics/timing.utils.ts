import type { LyricsDocument, LyricsSpan, LyricsSyncLevel, LyricsTiming } from '../../types/core/lyrics.model';
import { lyricsSyncLevelEnum } from '../../validators/lyrics.validators';
import { AppError } from '../error.utils';

const validTime = (value: number): boolean => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

function validateTiming({ start_ms: start, end_ms: end }: LyricsTiming): void {
    if (
        (start === undefined && end === undefined) ||
        (start !== undefined && !validTime(start)) ||
        (end !== undefined && (!validTime(end) || (start !== undefined && end < start)))
    ) {
        throw new AppError('Invalid timing in normalized lyrics', 502);
    }
}

const splitsSurrogatePair = (text: string, offset: number): boolean =>
    /[\uD800-\uDBFF]/.test(text.charAt(offset - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(offset));

function validateSpan(span: LyricsSpan, text: string): void {
    if (
        !Number.isInteger(span.from) ||
        !Number.isInteger(span.to) ||
        span.from < 0 ||
        span.to <= span.from ||
        span.to > text.length ||
        splitsSurrogatePair(text, span.from) ||
        splitsSurrogatePair(text, span.to)
    ) {
        throw new AppError('Invalid text range in normalized lyrics', 502);
    }
    validateTiming(span.timing);
}

export function orderedLyricsLevels(levels: ReadonlySet<LyricsSyncLevel>): LyricsSyncLevel[] {
    return levels.size ? lyricsSyncLevelEnum.options.filter((level) => levels.has(level)) : ['plain'];
}

/**
 * Validates canonical timing and reports the levels explicitly present in the source document.
 *
 * @example
 * getLyricsSyncLevels({ track: { title: 'A', artist: 'B' }, lines: [{ text: 'Hi' }] }); // ['plain']
 */
export function getLyricsSyncLevels(document: LyricsDocument): LyricsSyncLevel[] {
    const levels = new Set<LyricsSyncLevel>();
    let hasLyrics = false;
    for (const line of document.lines) {
        if (line.role !== 'instrumental' && line.text.trim()) hasLyrics = true;
        if (line.timing) {
            validateTiming(line.timing);
            levels.add('line');
        }
        for (const span of line.spans ?? []) {
            validateSpan(span, line.text);
            levels.add(span.level);
        }
    }
    if (!hasLyrics && !document.instrumental) throw new AppError('Empty normalized lyrics document', 502);
    for (const section of document.annotations?.sections ?? []) {
        if (section.timing) validateTiming(section.timing);
    }
    return orderedLyricsLevels(levels);
}

/** Groups source spans by level and orders them by text offset for one-pass rendering. */
export function getLyricsSpanLayers(spans: readonly LyricsSpan[]): Map<LyricsSpan['level'], LyricsSpan[]> {
    const layers = new Map<LyricsSpan['level'], LyricsSpan[]>();
    for (const span of spans) {
        const layer = layers.get(span.level);
        if (layer) layer.push(span);
        else layers.set(span.level, [span]);
    }
    for (const layer of layers.values()) layer.sort((a, b) => a.from - b.from);
    return layers;
}
