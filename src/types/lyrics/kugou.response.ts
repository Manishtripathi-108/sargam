/**
 * Kugou Lyrics API Response Types
 */

/** Candidate entry returned by `lyrics.kugou.com/search`. */
export interface KugouSearchCandidate {
    id: string;
    accesskey: string;
    song?: string;
    singer?: string;
    /** Track duration in milliseconds. */
    duration?: number;
    score?: number;
    language?: string;
    /** KuGou's KRC variant code. Lookup prefers type 2. The downloaded timing tags determine the actual sync level. */
    krctype?: number;
}

/** Response envelope from `lyrics.kugou.com/search`. */
export interface KugouSearchResponse {
    status?: number;
    errcode?: number;
    errmsg?: string;
    candidates?: KugouSearchCandidate[];
}

/** Track entry returned by KuGou mobile song search (`/api/v3/search/song`). */
export interface KugouSongInfo {
    hash?: string;
    songname?: string;
    singername?: string;
    album_name?: string;
    /** Track duration in seconds. */
    duration?: number;
}

/** Response envelope from KuGou mobile song search (`/api/v3/search/song`). */
export interface KugouSongSearchResponse {
    status?: number;
    errcode?: number;
    data?: {
        info?: KugouSongInfo[];
    };
}

/** Response envelope from `lyrics.kugou.com/download`. */
export interface KugouDownloadResponse {
    status?: number;
    errcode?: number;
    errmsg?: string;
    content?: string;
    fmt?: string;
}

/** Decoded JSON structure stored in KRC `[language:...]` base64 headers. */
export interface KugouLanguageHeader {
    content?: Array<{
        type?: number;
        language?: string;
        lyricContent?: string[][];
    }>;
}
