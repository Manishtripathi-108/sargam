import type { LyricsTrack } from '../../../types/core/lyrics.model';

const normalize = (text: string) =>
    text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\p{P}\s]+/gu, ' ')
        .trim();

export function matchesDuration(actual?: number, expected?: number): boolean {
    return expected === undefined || (actual !== undefined && Math.abs(actual - expected) <= 2000);
}

/** Keep edition markers and require the requested artist. An ISRC cannot be confirmed by LRCLIB. */
export function matchesTrack(track: LyricsTrack, record: LyricsTrack): boolean {
    const title = normalize(track.title);
    const artist = normalize(track.artist);
    if (!title || !artist || title !== normalize(record.title)) return false;
    if (!matchesDuration(record.duration_ms, track.duration_ms)) return false;
    if (track.album && (!record.album || normalize(track.album) !== normalize(record.album))) return false;
    return (
        normalize(record.artist) === artist ||
        record.artist.split(/\s*(?:[,;]|\sfeat\.?\s|\sft\.?\s)\s*/iu).some((name) => normalize(name) === artist)
    );
}
