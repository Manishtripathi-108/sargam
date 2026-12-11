/**
 * Deezer Lyrics & Auth API Response Types
 */

/** Response from `https://auth.deezer.com/login/renew`. */
export interface DeezerAuthResponse {
    jwt?: string;
    refresh_token?: string;
}

/** Track item from `https://api.deezer.com/search/track`. */
export interface DeezerSearchTrack {
    id: number;
    title: string;
    /** Duration in seconds. */
    duration?: number;
    isrc?: string;
    artist?: { name?: string };
    album?: { title?: string };
}

/** Response envelope from `https://api.deezer.com/search/track`. */
export interface DeezerSearchResponse {
    data?: DeezerSearchTrack[];
}

/** Word-level token inside Deezer GraphQL `synchronizedWordByWordLines`. */
export interface DeezerSyncWord {
    start: number;
    end: number;
    word: string;
}

/** Line-level entry inside Deezer GraphQL `synchronizedLines`. */
export interface DeezerSyncLine {
    milliseconds: number | string;
    duration?: number | string;
    line: string;
}

/** GraphQL response envelope from `https://pipe.deezer.com/api` `GetLyrics`. */
export interface DeezerGraphQLLyricsResponse {
    data?: {
        track?: {
            lyrics?: {
                id?: string;
                text?: string;
                writers?: string;
                copyright?: string;
                license?: string;
                synchronizedWordByWordLines?: Array<{
                    start: number;
                    end: number;
                    words?: DeezerSyncWord[];
                }>;
                synchronizedLines?: DeezerSyncLine[];
            };
        };
    };
    errors?: Array<{ message?: string }>;
}
