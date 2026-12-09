/**
 * PaxSenix Proxy & iTunes Lookup API Response Types
 */

/** Catalog track item returned by keyless iTunes Search API (`itunes.apple.com/search`). */
export interface ITunesTrack {
    trackId?: number;
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    trackTimeMillis?: number;
}

/** Response envelope from `itunes.apple.com/search`. */
export interface ITunesSearchResponse {
    results?: ITunesTrack[];
}

/** Word/syllable entry inside PaxSenix `/apple-music/lyrics` JSON responses. */
export interface PaxSenixWord {
    text?: string;
    timestamp?: number;
    endtime?: number;
    duration?: number;
    part?: boolean;
}

/** Line entry inside PaxSenix `/apple-music/lyrics` JSON responses. */
export interface PaxSenixLine {
    agent?: string;
    background?: boolean;
    backgroundText?: PaxSenixWord[];
    duration?: number;
    endtime?: number;
    key?: string;
    sectionBegin?: number;
    sectionEnd?: number;
    structure?: string;
    text?: PaxSenixWord[] | string;
}

/** Top-level response returned by PaxSenix lyrics proxy endpoints. */
export interface PaxSenixResponse {
    content?: PaxSenixLine[] | string;
    ttmlContent?: string;
    elrcMultiPerson?: string;
    elrc?: string;
    lrc?: string;
    plain?: string;
    source?: string;
    type?: string;
    metadata?: {
        agents?: Array<{ id?: string; type?: string; name?: string }>;
        duration?: number;
        language?: string;
        songwriters?: string[];
    };
}
