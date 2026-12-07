/**
 * SimpMusic Community Lyrics API Response Types
 */

/** Entry returned by SimpMusic community lyrics endpoint (`/v1/{videoId}`). */
export interface SimpMusicEntry {
    videoId?: string;
    songTitle?: string;
    /** Duration in seconds. */
    duration?: number;
    richSyncLyrics?: string | null;
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
    plainLyric?: string | null;
}

/** Response envelope from SimpMusic lyrics endpoint. */
export interface SimpMusicApiResponse {
    success?: boolean;
    data?: SimpMusicEntry[];
}
