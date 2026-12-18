import type { LyricsDocument, LyricsOutputOptions, LyricsPayload } from '../types/core/lyrics.model';
import { LYRICS_FORMAT_SYNC_LEVELS } from '../validators/lyrics.validators';
import { renderLrc } from './lyrics/lrc.utils';
import { getLyricsSyncLevels } from './lyrics/timing.utils';
import { renderTtml } from './lyrics/ttml.utils';

const plainLines = (document: LyricsDocument): string =>
    document.lines
        .map((line) => (line.role === 'instrumental' ? '♪' : line.text.trim()))
        .join('\n')
        .trim();

/**
 * Validate the source once and report only the timing encoded by the chosen format.
 * Return null if the requested representation is unavailable.
 *
 * @example
 * convertLyrics({ track: { title: 'A', artist: 'B' }, lines: [{ text: 'Hi' }] }, { format: 'text' });
 */
export function convertLyrics(document: LyricsDocument, { format, sync }: LyricsOutputOptions): LyricsPayload | null {
    const levels = getLyricsSyncLevels(document);
    if (sync && !LYRICS_FORMAT_SYNC_LEVELS[format].includes(sync)) return null;

    switch (format) {
        case 'structured':
            if (sync && !levels.includes(sync)) return null;
            return { format, sync_levels: levels, lines: document.lines };
        case 'text':
            return { format, sync_levels: ['plain'], content: plainLines(document) };
        case 'ttml':
            return renderTtml(document, sync);
        case 'lrc':
        case 'elrc':
            return renderLrc(document.lines, format, sync);
    }
}

export { getLyricsSyncLevels, hasSequentialSpans } from './lyrics/timing.utils';
export { markInstrumentalGaps } from './lyrics/gaps.utils';
