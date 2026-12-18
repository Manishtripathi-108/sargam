import type { LyricsTrack } from '../../../types/core/lyrics.model';
import type { LrclibRecord } from './lrclib.response';

const normalize = (text: string) =>
    text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\p{P}\s]+/gu, ' ')
        .trim();

export function matchesDuration(seconds?: number | null, durationMs?: number): boolean {
    return durationMs === undefined || (seconds != null && Math.abs(seconds * 1000 - durationMs) <= 2000);
}

/** Keep edition markers and require the requested artist. An ISRC cannot be confirmed by LRCLIB. */
export function matchesTrack(track: LyricsTrack, record: LrclibRecord): boolean {
    const title = normalize(track.title);
    const artist = normalize(track.artist);
    if (!title || !artist || title !== normalize(record.trackName)) return false;
    if (!matchesDuration(record.duration, track.duration_ms)) return false;
    if (track.album && record.albumName && normalize(track.album) !== normalize(record.albumName)) return false;
    return (
        normalize(record.artistName) === artist ||
        record.artistName.split(/\s*(?:[,;]|\sfeat\.?\s|\sft\.?\s)\s*/iu).some((name) => normalize(name) === artist)
    );
}
