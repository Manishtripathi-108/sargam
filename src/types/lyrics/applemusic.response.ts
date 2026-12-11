/**
 * Apple Music Lyrics API Response Types
 */

/** Apple Music catalog song attributes from `amp-api.music.apple.com/v1`. */
export interface AppleMusicSongAttributes {
    name?: string;
    artistName?: string;
    albumName?: string;
    durationInMillis?: number;
    isrc?: string;
    hasLyrics?: boolean;
    hasTimeSyncedLyrics?: boolean;
    songwriterNames?: string[];
    composerName?: string;
}

/** Apple Music catalog song resource item. */
export interface AppleMusicSong {
    id: string;
    type?: string;
    attributes?: AppleMusicSongAttributes;
}

/** Response envelope from `GET /v1/catalog/{sf}/search` and ISRC filter lookups. */
export interface AppleMusicSearchResponse {
    data?: AppleMusicSong[];
    results?: {
        songs?: {
            data?: AppleMusicSong[];
        };
    };
}

/** Response envelope from `/syllable-lyrics` and `/lyrics` endpoints. */
export interface AppleMusicLyricsResponse {
    data?: Array<{
        attributes?: {
            ttml?: string;
            ttmlLocalizations?: string;
        };
    }>;
}

/** Response envelope from `GET /v1/me/account?meta=subscription`. */
export interface AppleMusicAccountResponse {
    meta?: {
        subscription?: {
            active?: boolean;
            storefront?: string;
        };
    };
}
