/**
 * LRCLIB API Response Types
 */

/** Upstream track and lyrics record returned by LRCLIB (`/api/get`, `/api/search`). */
export interface LrcLibApiRecord {
    id: number;
    name?: string;
    trackName: string;
    artistName: string;
    albumName?: string | null;
    duration?: number | null;
    instrumental?: boolean;
    hasWordSync?: boolean;
    plainLyrics?: string | null;
    syncedLyrics?: string | null;
    lyricsfile?: string | null;
}
