import type {
    LyricsCandidate,
    LyricsDocument,
    LyricsLine,
    LyricsSyncLevel,
    LyricsTrack,
} from '../../../types/core/lyrics.model';
import { AppError } from '../../../utils/error.utils';
import { markInstrumentalGaps } from '../../../utils/lyrics/gaps.utils';
import { matchesTrack } from './lrclib.match';
import { parseLrc, parseLyricsfile, parseTimedLine } from './lrclib.parser';
import type { LrclibRecord, LrclibSummary, Lyricsfile } from './lrclib.response';

export function mapTrack(record: LrclibRecord, metadata?: Lyricsfile['metadata']): LyricsTrack {
    const track: LyricsTrack = {
        title: record.trackName,
        artist: record.artistName,
        album: record.albumName?.trim() || undefined,
        duration_ms: record.duration == null ? undefined : Math.round(record.duration * 1000),
    };
    // The embedded file can have more precise timing, but it must describe the same recording.
    if (metadata) {
        const identity = {
            title: metadata.title,
            artist: metadata.artist,
            album: track.album && metadata.album ? metadata.album : undefined,
            duration_ms: record.duration == null ? undefined : (metadata.duration_ms ?? undefined),
        };
        if (!matchesTrack(identity, track)) throw new AppError('LRCLIB Lyricsfile does not match the record', 502);
        track.album ??= metadata.album || undefined;
        track.duration_ms = metadata.duration_ms ?? track.duration_ms;
    }
    return track;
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
    const track = mapTrack(record, file?.metadata);
    const instrumental = record.instrumental || file?.metadata.instrumental === true;
    let lines: readonly LyricsLine[] = [];
    if (!instrumental) {
        if (file?.lines?.some((line) => line.text.trim())) lines = file.lines.map(parseTimedLine);
        else if (record.syncedLyrics) lines = parseLrc(record.syncedLyrics);
        if (lines.some((line) => line.text.trim())) {
            lines = markInstrumentalGaps(lines);
        } else {
            const plain = file?.plain?.trim() || record.plainLyrics?.trim();
            if (!plain) throw new AppError('LRCLIB returned no usable lyrics', 502);
            lines = plain.split(/\r?\n/u).map((text) => ({ text }));
        }
    }
    return {
        track,
        source: { id: String(record.id) },
        instrumental,
        lines,
        annotations: file?.metadata.language ? { language: file.metadata.language } : undefined,
    };
}
