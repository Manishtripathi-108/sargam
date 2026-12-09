/**
 * Musixmatch API Response Types
 */

/** Track metadata object returned by Musixmatch `track.search`. */
export interface MusixmatchTrack {
    track_id: number;
    track_name: string;
    artist_name: string;
    album_name?: string;
    /** Track length in seconds. */
    track_length?: number;
    has_lyrics?: number;
    has_subtitles?: number;
    has_richsync?: number;
}

/** Standard Musixmatch `message` API envelope. */
export interface MusixmatchEnvelope<T> {
    message?: {
        header?: { status_code?: number };
        body?: T;
    };
}

/** Subtitle entry inside `track.subtitle.get` (`subtitle_format=mxm`). */
export interface MusixmatchSubtitleItem {
    text?: string;
    time?: { total?: number };
}

/** Richsync line entry inside `track.richsync.get`. */
export interface MusixmatchRichSyncLine {
    ts?: number;
    te?: number;
    x?: string;
    l?: Array<{ c?: string; o?: number }>;
}
