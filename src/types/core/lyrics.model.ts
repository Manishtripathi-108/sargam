import type { LyricsSource } from '../../validators/common.validators';

/* ---------------------------------- Enums --------------------------------- */

/** Granularity of timing data carried by a normalized {@link Lyrics} payload. */
export type LyricsSyncType = 'syllable' | 'word' | 'line' | 'unsynced';

/** External lyrics provider identifier supported by `/api/lyrics`. */
export type LyricsProviderId = LyricsSource;

/* -------------------------------- Timing ---------------------------------- */

/** Sub-word syllable timing span parsed from Apple TTML, KPoe v2, or LRCLIB v1 `lyricsfile`. */
export type LyricSyllable = {
    text: string;
    start_ms: number;
    end_ms: number;
};

/** Single word inside a lyric line with merged start/end bounds across its syllables. */
export type LyricWord = {
    text: string;
    start_ms: number;
    end_ms: number;
    /** Constituent syllable splits when upstream supplies sub-word timing. */
    syllables?: LyricSyllable[];
};

/** Answering / backing vocal sub-line (e.g. TTML `ttm:role="x-bg"` or trailing parenthetical vocals). */
export type LyricBackgroundLine = {
    text: string;
    start_ms: number | null;
    end_ms: number | null;
    words?: LyricWord[];
    translation?: string | null;
    transliteration?: string | null;
};

/** Normalized lyric line with optional timing, word runs, backing vocals, and translations. */
export type LyricLine = {
    text: string;
    /** Line start offset in milliseconds, or `null` for unsynced lyrics. */
    start_ms: number | null;
    /** Line end offset in milliseconds when known from upstream timings, otherwise `null`. */
    end_ms: number | null;
    /** `true` when the line marks an instrumental interlude / break. */
    is_instrumental?: boolean;
    /** Singer/agent key when multi-vocalists are annotated (e.g. `v1`, `v2`). */
    singer?: string | null;
    /** Song section label when annotated (e.g. `Verse`, `Chorus`, `Bridge`). */
    section?: string | null;
    words?: LyricWord[];
    background?: LyricBackgroundLine | null;
    translation?: string | null;
    transliteration?: string | null;
};

/* -------------------------------- Formats --------------------------------- */

/** Serialized lyric representations derived uniformly for every normalized response. */
export type LyricsFormats = {
    /** Unsynced plain-text lyrics with normalized newlines. */
    plain: string | null;
    /** Standard `[mm:ss.xx]line` LRC format when line timing is available. */
    lrc: string | null;
    /** Enhanced A2 `[mm:ss.xx]<mm:ss.xxx>word` format when word or syllable timing is available. */
    elrc: string | null;
    /** Multi-person LRC (`v1: ...`) when singer/agent attribution is present. */
    lrc_multi_person?: string | null;
    /** Multi-person Enhanced LRC (`v1: <...>`) when word timing and agent attribution coexist. */
    elrc_multi_person?: string | null;
    /** Raw Apple TTML XML document when returned by TTML-capable upstream providers. */
    ttml?: string | null;
};

/* -------------------------------- Metadata -------------------------------- */

/** Translated lyric track keyed to line keys/indices from TTML `<translations>` or KPoe metadata. */
export type LyricsTranslationTrack = {
    language: string;
    type?: string | null;
    lines: Array<{
        key: string | null;
        line_index: number;
        text: string;
    }>;
};

/** Structural song section span annotated by Apple TTML or KPoe (`Verse`, `Chorus`, etc.). */
export type LyricsSection = {
    name: string;
    start_ms: number;
    end_ms: number;
};

/** Vocalist/agent descriptor extracted from TTML `<ttm:agent>` or KPoe metadata. */
export type LyricsAgent = {
    id: string;
    type: string;
    name: string | null;
};

/** Supplemental track, attribution, structural, and localization metadata accompanying {@link Lyrics}. */
export type LyricsMetadata = {
    /** Upstream provider record ID (LRCLIB ID, Apple track ID, Musixmatch track ID, or YouTube video ID). */
    provider_id: string | null;
    /** Underlying source reported by aggregator APIs (e.g. `Apple Music`, `Musixmatch`, `LRCLIB`). */
    upstream_source: string | null;
    track_name: string | null;
    artist_name: string | null;
    album_name: string | null;
    /** Matched track duration in milliseconds when reported upstream. */
    duration_ms: number | null;
    language: string | null;
    /** `true` when lyric text uses a right-to-left script (Arabic, Hebrew, Syriac, Thaana). */
    is_rtl: boolean;
    songwriters: string[];
    agents: LyricsAgent[];
    sections: LyricsSection[];
    translations: LyricsTranslationTrack[];
    has_transliteration: boolean;
    copyright: string | null;
};

/* ------------------------------- Core Model ------------------------------- */

/**
 * Unified lyrics payload mapped into by all external lyrics providers (`/api/lyrics`).
 */
export type Lyrics = {
    source: LyricsProviderId;
    sync_type: LyricsSyncType;
    synced: boolean;
    word_synced: boolean;
    syllable_synced: boolean;
    instrumental: boolean;
    formats: LyricsFormats;
    lines: LyricLine[];
    metadata: LyricsMetadata;
};

/* ---------------------------- Search & Discovery -------------------------- */

/** Search hit summary returned by `GET /api/lyrics/search`. */
export type LyricsSearchItem = {
    id: string;
    source: LyricsProviderId;
    track_name: string;
    artist_name: string;
    album_name: string | null;
    duration_ms: number | null;
    instrumental: boolean;
    has_synced: boolean;
    has_word_sync: boolean;
    has_plain: boolean;
    preview: string | null;
};

/** Capability and runtime availability descriptor returned by `GET /api/lyrics/sources`. */
export type LyricsSourceInfo = {
    id: LyricsProviderId;
    name: string;
    description: string;
    configured: boolean;
    supports_word_sync: boolean;
    supports_line_sync: boolean;
    supports_plain: boolean;
    supports_search: boolean;
    supports_get_by_id: boolean;
    requires_video_id: boolean;
};
