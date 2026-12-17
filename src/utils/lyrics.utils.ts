import type { LyricsDocument, LyricsOutputOptions, LyricsPayload, LyricsSyncLevel } from '../types/core/lyrics.model';
import { LYRICS_FORMAT_SYNC_LEVELS } from '../validators/lyrics.validators';
import { prepareLrc } from './lyrics/lrc.utils';
import { getLyricsSyncLevels } from './lyrics/timing.utils';
import { prepareTtml } from './lyrics/ttml.utils';

const plainLines = (document: LyricsDocument): string =>
    document.lines
        .filter((line) => line.role !== 'instrumental')
        .map((line) => line.text.trim())
        .join('\n')
        .trim();

/**
 * Validates source timing and prepares only the requested representation. Rendering can be deferred
 * until the service has chosen a document. Returns null if the format or level cannot be served.
 *
 * @example
 * prepareLyricsConversion({ track: { title: 'A', artist: 'B' }, lines: [{ text: 'Hi' }] }, { format: 'text' })?.render();
 */
export function prepareLyricsConversion(document: LyricsDocument, { format, sync }: LyricsOutputOptions) {
    const sourceLevels = getLyricsSyncLevels(document);
    if (sync && !LYRICS_FORMAT_SYNC_LEVELS[format].includes(sync)) return null;
    if (format === 'structured') {
        if (sync && !sourceLevels.includes(sync)) return null;
        return {
            sourceLevels,
            outputLevels: sourceLevels,
            render: (): LyricsPayload => ({
                format,
                sync_level: sourceLevels.at(-1) ?? 'plain',
                sync_levels: sourceLevels,
                lines: document.lines,
            }),
        };
    }

    const output =
        format === 'text'
            ? { levels: ['plain'] as LyricsSyncLevel[], render: () => plainLines(document) }
            : format === 'ttml'
              ? prepareTtml(document, sync)
              : prepareLrc(document.lines, format === 'elrc', sync);
    if (!output) return null;

    return {
        sourceLevels,
        outputLevels: output.levels,
        render: (): LyricsPayload => ({
            format,
            sync_level: output.levels.at(-1) ?? 'plain',
            sync_levels: output.levels,
            content: output.render(),
        }),
    };
}

/**
 * Converts canonical lyrics to a consumer format, preserving the timing level actually rendered.
 *
 * @example
 * convertLyrics({ track: { title: 'A', artist: 'B' }, lines: [{ text: 'Hi' }] }, { format: 'text' });
 */
export const convertLyrics = (document: LyricsDocument, options: LyricsOutputOptions): LyricsPayload | null =>
    prepareLyricsConversion(document, options)?.render() ?? null;

export { getLyricsSyncLevels } from './lyrics/timing.utils';
