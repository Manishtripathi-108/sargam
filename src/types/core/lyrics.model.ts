/* ---------------------------------- Enums --------------------------------- */

/** Supported output formats selectable via `GET /api/lyrics?format=...`. */
export type LyricsFormat = 'plain' | 'lrc' | 'elrc' | 'ttml' | 'structured';

/** Timing granularity carried by a normalized lyrics result. */
export type LyricsSyncLevel = 'syllable' | 'word' | 'line' | 'unsynced';

/** Priority tier used when orchestrating direct vs fallback lyrics providers. */
export type LyricsProviderTier = 'direct' | 'credential' | 'fallback';

/** External lyrics provider identifier supported by `/api/lyrics`. */
export type LyricsProviderId =
    | 'lrcred'
    | 'lrclib'
    | 'qqmusic'
    | 'kugou'
    | 'applemusic'
    | 'spotify'
    | 'deezer'
    | 'musixmatch'
    | 'betterlyrics'
    | 'paxsenix'
    | 'lyricsplus'
    | 'kpoe'
    | 'simpmusic';

/* ----------------------------- Structured Lines --------------------------- */

/** Sub-word syllable timing span in milliseconds. */
export interface LyricSyllable {
    text: string;
    start_ms: number;
    end_ms: number;
}

/** Word timing span with optional constituent sub-word syllables. */
export interface LyricWord {
    text: string;
    start_ms: number;
    end_ms: number;
    syllables?: LyricSyllable[];
}

/** Backing or answering vocal sub-line attached to a parent {@link LyricLine}. */
export interface LyricBackgroundLine {
    text: string;
    start_ms?: number;
    end_ms?: number;
    words?: LyricWord[];
    translation?: string;
    transliteration?: string;
}

/** Normalized lyric line item preserving timing, multi-vocal singer, section, and localization data. */
export interface LyricLine {
    text: string;
    start_ms?: number;
    end_ms?: number;
    is_instrumental?: boolean;
    /** Singer/agent key when multiple vocalists are present (e.g. `v1`, `v2`). */
    singer?: string;
    /** Structural song section name (e.g. `Verse`, `Chorus`, `Bridge`). */
    section?: string;
    words?: LyricWord[];
    background?: LyricBackgroundLine;
    translation?: string;
    transliteration?: string;
}

/* -------------------------------- Metadata -------------------------------- */

/** Translated lyric line collection keyed by line index and optional TTML key. */
export interface LyricsTranslationTrack {
    language: string;
    type?: string;
    lines: Array<{
        key?: string;
        line_index: number;
        text: string;
    }>;
}

/** Structural song section time span. */
export interface LyricsSection {
    name: string;
    start_ms: number;
    end_ms: number;
}

/** Vocalist/agent descriptor extracted from multi-vocal lyrics. */
export interface LyricsAgent {
    id: string;
    type: string;
    name?: string;
}

/** Clean track and source attribution metadata for a matched lyrics result. */
export interface LyricsMetadata {
    provider: LyricsProviderId;
    /** Underlying source reported by aggregator/mirror fallbacks when distinct from `provider`. */
    upstream_source?: string;
    provider_id?: string;
    title?: string;
    artist?: string;
    album?: string;
    duration_ms?: number;
    isrc?: string;
    language?: string;
    is_rtl?: boolean;
    instrumental: boolean;
    songwriters?: string[];
    copyright?: string;
    license?: string;
    agents?: LyricsAgent[];
    sections?: LyricsSection[];
    translations?: LyricsTranslationTrack[];
}

/* ---------------------------- Internal Core Model ------------------------- */

/**
 * Internal unified lyrics document returned by every lyrics provider adapter.
 * Format serialization (`plain`, `lrc`, `elrc`, `ttml`, `structured`) happens
 * once after orchestration so only the requested representation is emitted.
 */
export interface NormalizedLyricsDocument {
    provider: LyricsProviderId;
    sync_level: LyricsSyncLevel;
    instrumental: boolean;
    lines: LyricLine[];
    /** Raw plain text override preserved directly from upstream when unsynced/supplied. */
    plain_text?: string;
    /** Raw LRC override preserved directly from upstream when exact LRC lines exist. */
    lrc_text?: string;
    /** Raw eLRC override preserved directly from upstream when native A2 eLRC exists. */
    elrc_text?: string;
    /** Native Apple TTML XML document when provided by a TTML-capable upstream source. */
    ttml_xml?: string;
    metadata: LyricsMetadata;
}

/* ---------------------------- HTTP Response Shapes ------------------------ */

/** Text-format lyrics payload (`plain`, `lrc`, `elrc`, `ttml`). */
export interface LyricsTextPayload {
    format: Exclude<LyricsFormat, 'structured'>;
    sync_level: LyricsSyncLevel;
    content: string;
}

/** Structured JSON lyrics payload (`structured`). */
export interface LyricsStructuredPayload {
    format: 'structured';
    sync_level: LyricsSyncLevel;
    lines: LyricLine[];
}

/** Serialized response returned inside `{ success: true, data: ... }` for `GET /api/lyrics`. */
export interface LyricsLookupResponse {
    lyrics: LyricsTextPayload | LyricsStructuredPayload;
    meta: LyricsMetadata;
}

/** Lightweight track candidate returned by `GET /api/lyrics/search`. */
export interface LyricsSearchCandidate {
    id: string;
    provider: LyricsProviderId;
    title: string;
    artist: string;
    album?: string;
    duration_ms?: number;
    isrc?: string;
    instrumental?: boolean;
    sync_levels: LyricsSyncLevel[];
}

/** Lightweight search result envelope returned inside `{ success: true, data: ... }` for `GET /api/lyrics/search`. */
export interface LyricsSearchResponse {
    items: LyricsSearchCandidate[];
    total: number;
}
