import type {
    LyricsCandidate,
    LyricsDocument,
    LyricsLine,
    LyricsSyncLevel,
    LyricsTrack,
} from '../../../types/core/lyrics.model';
import { AppError } from '../../../utils/error.utils';
import { markInstrumentalGaps } from '../../../utils/lyrics/gaps.utils';
import { parseLrc, parseLyricsfile, parseTimedLine } from './lrclib.parser';
import type { LrclibRecord, LrclibSummary } from './lrclib.response';

function mapTrack(record: LrclibRecord, durationMs?: number | null): LyricsTrack {
    return {
        title: record.trackName,
        artist: record.artistName,
        album: record.albumName?.trim() || undefined,
        duration_ms: durationMs || (record.duration ? Math.round(record.duration * 1000) : undefined),
    };
}

/** V2 reports availability without transferring lyrics. Preserve unknown availability by omitting levels. */
export function mapCandidate(record: LrclibSummary): LyricsCandidate {
    const levels: LyricsSyncLevel[] = [];
    if (record.hasPlainLyrics) levels.push('plain');
    if (record.hasSyncedLyrics) levels.push('line');
    if (record.hasWordSync) levels.push('word');
    return {
        id: String(record.id),
        provider: 'lrclib',
        track: mapTrack(record),
        instrumental: record.instrumental,
        sync_levels: levels.length ? levels : undefined,
    };
}

/** Prefer native millisecond lines even for line-only tracks. LRC drops supplied line ends. */
export function mapDocument(record: LrclibRecord): LyricsDocument {
    const file = parseLyricsfile(record.lyricsfile);
    const instrumental = record.instrumental || file?.metadata.instrumental === true;
    let lines: readonly LyricsLine[] = [];
    if (!instrumental) {
        if (file?.lines?.length) lines = file.lines.map(parseTimedLine);
        if (!lines.length && record.syncedLyrics) lines = parseLrc(record.syncedLyrics);
        if (lines.some((line) => line.text.trim())) {
            lines = markInstrumentalGaps(lines);
        } else {
            const plain = file?.plain?.trim() || record.plainLyrics?.trim();
            if (!plain) throw new AppError('LRCLIB returned no usable lyrics', 502);
            lines = plain.split(/\r?\n/u).map((text) => ({ text }));
        }
    }
    return {
        track: mapTrack(record, file?.metadata.duration_ms),
        source: { id: String(record.id) },
        instrumental,
        lines,
        annotations: file?.metadata.language ? { language: file.metadata.language } : undefined,
    };
}
