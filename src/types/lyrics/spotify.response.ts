/**
 * Spotify Auth, Search & Color Lyrics API Response Types
 */

/** Response from `https://open.spotify.com/api/token`. */
export interface SpotifyWebTokenResponse {
    clientId?: string;
    accessToken?: string;
    accessTokenExpirationTimestampMs?: number;
}

/** Response from `https://open.spotify.com/api/server-time`. */
export interface SpotifyServerTimeResponse {
    serverTime?: number;
}

/** Response from `https://accounts.spotify.com/api/token`. */
export interface SpotifyApiTokenResponse {
    access_token?: string;
    expires_in?: number;
}

/** Spotify Web API track resource item. */
export interface SpotifyTrackItem {
    id: string;
    name: string;
    duration_ms?: number;
    artists?: Array<{ name?: string }>;
    album?: { name?: string };
    external_ids?: { isrc?: string };
}

/** Response from `https://api.spotify.com/v1/search`. */
export interface SpotifySearchResponse {
    tracks?: {
        items?: SpotifyTrackItem[];
    };
}

/** Syllable entry on Spotify Color Lyrics v2 lines. */
export interface SpotifyLyricsSyllable {
    startTimeMs?: number | string;
    endTimeMs?: number | string;
    text?: string;
}

/** Line entry on Spotify Color Lyrics v2 payload. */
export interface SpotifyLyricsLine {
    startTimeMs?: number | string;
    endTimeMs?: number | string;
    words?: string;
    syllables?: SpotifyLyricsSyllable[];
}

/** Response from `https://spclient.wg.spotify.com/color-lyrics/v2/track/{id}`. */
export interface SpotifyColorLyricsResponse {
    lyrics?: {
        syncType?: string;
        providerDisplayName?: string;
        language?: string;
        songWriters?: string[];
        lines?: SpotifyLyricsLine[];
    };
}
